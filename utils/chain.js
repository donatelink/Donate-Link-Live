import {
  BrowserProvider,
  Contract,
  JsonRpcProvider,
  formatEther,
  parseEther,
  parseUnits,
} from "ethers";
import registryArtifact from "./contract/DonationRegistry.json";

// The same DonationRegistry contract is deployed on two testnets. Both are EVM
// chains, so an NGO's one 0x wallet address receives on either; balances are
// kept separately per network.
export const CHAINS = {
  // Polygon Amoy testnet. Free POL: https://faucet.polygon.technology
  polygon: {
    key: "polygon",
    dbChain: "polygon-amoy", // value stored in donations.chain
    label: "Polygon Amoy",
    symbol: "POL",
    explorerName: "PolygonScan",
    chainId: 80002,
    chainIdHex: "0x13882",
    chainName: "Polygon Amoy Testnet",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    // The official rpc-amoy.polygon.technology endpoint was unreachable (2026-08-29),
    // so we lead with a public node that responds. MetaMask falls back down the list.
    rpcUrls: ["https://polygon-amoy-bor-rpc.publicnode.com", "https://polygon-amoy.drpc.org"],
    blockExplorerUrls: ["https://amoy.polygonscan.com"],
    contractAddress: process.env.NEXT_PUBLIC_DONATION_CONTRACT_ADDRESS || "",
    // Amoy rejects tips under 25 gwei.
    minTipGwei: "30",
  },
  // Ethereum Sepolia testnet. Free ETH: Google Cloud Web3 faucet.
  ethereum: {
    key: "ethereum",
    dbChain: "sepolia",
    label: "Ethereum Sepolia",
    symbol: "ETH",
    explorerName: "Etherscan",
    chainId: 11155111,
    chainIdHex: "0xaa36a7",
    chainName: "Sepolia",
    nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"],
    blockExplorerUrls: ["https://sepolia.etherscan.io"],
    contractAddress: process.env.NEXT_PUBLIC_SEPOLIA_CONTRACT_ADDRESS || "",
    // Sepolia base fee is tiny; a small tip is enough and keeps test donations cheap.
    minTipGwei: "0.05",
  },
};

// Kept for older imports: the Polygon network config.
export const AMOY = CHAINS.polygon;
export const CONTRACT_ADDRESS = CHAINS.polygon.contractAddress;
export const REGISTRY_ABI = registryArtifact.abi;

export function getChain(key) {
  return CHAINS[key] || CHAINS.polygon;
}

export function hasMetaMask() {
  return typeof window !== "undefined" && typeof window.ethereum !== "undefined";
}

export function explorerTxUrl(hash, key = "polygon") {
  return `${getChain(key).blockExplorerUrls[0]}/tx/${hash}`;
}

export function explorerAddressUrl(address, key = "polygon") {
  return `${getChain(key).blockExplorerUrls[0]}/address/${address}`;
}

export function shortAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Turn a raw wallet/RPC error into something a donor can actually read. */
export function friendlyChainError(err, key = "polygon") {
  const chain = getChain(key);
  const code = err?.code;
  const noFunds = `Not enough ${chain.symbol} in your wallet to cover the donation plus gas.`;
  if (code === 4001 || code === "ACTION_REJECTED") return "You rejected the transaction in MetaMask.";
  if (code === -32002) return "MetaMask already has a pending request — open the extension to finish it.";
  if (code === "INSUFFICIENT_FUNDS") return noFunds;
  if (code === "NETWORK_ERROR") return `Could not reach the ${chain.label} network. Check your connection and retry.`;
  const msg =
    err?.info?.error?.data?.message ||
    err?.info?.error?.message ||
    err?.error?.message ||
    err?.shortMessage ||
    err?.message ||
    "";
  if (/user rejected/i.test(msg)) return "You rejected the transaction in MetaMask.";
  if (/insufficient funds|out ?of ?funds/i.test(msg)) return noFunds;
  return msg || "Something went wrong talking to the blockchain.";
}

/** Prompt MetaMask for accounts. Returns the connected address. */
export async function connectWallet() {
  if (!hasMetaMask()) {
    throw new Error("MetaMask is not installed. Install it from metamask.io to donate with crypto.");
  }
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  if (!accounts?.length) throw new Error("No wallet account was returned by MetaMask.");
  return accounts[0];
}

/** Make sure the wallet is on the given chain, adding the network if it is unknown. */
export async function ensureChain(key = "polygon") {
  if (!hasMetaMask()) throw new Error("MetaMask is not installed.");
  const chain = getChain(key);
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: chain.chainIdHex }],
    });
  } catch (err) {
    // 4902 = chain not added to this wallet yet.
    if (err?.code === 4902 || err?.data?.originalError?.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: chain.chainIdHex,
            chainName: chain.chainName,
            nativeCurrency: chain.nativeCurrency,
            rpcUrls: chain.rpcUrls,
            blockExplorerUrls: chain.blockExplorerUrls,
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export function ensureAmoy() {
  return ensureChain("polygon");
}

export async function getSigner() {
  const provider = new BrowserProvider(window.ethereum);
  return provider.getSigner();
}

export function getRegistry(signer, key = "polygon") {
  const { contractAddress, label } = getChain(key);
  if (!contractAddress) {
    throw new Error(`No ${label} contract address configured. Set it after deploying.`);
  }
  return new Contract(contractAddress, REGISTRY_ABI, signer);
}

export async function getBalance(address) {
  const provider = new BrowserProvider(window.ethereum);
  return formatEther(await provider.getBalance(address));
}

export const getBalancePol = getBalance;

/**
 * Send a donation through DonationRegistry on the chosen chain.
 * Connects, switches network, submits the tx and waits for one confirmation.
 * `amount` is in the chain's own coin (POL or ETH).
 * @returns {{hash: string, from: string, onchainId: number|null, contractAddress: string}}
 */
export async function sendDonation({ ngoWallet, ngoId, cause, amount, chainKey = "polygon" }) {
  const chain = getChain(chainKey);
  await connectWallet();
  await ensureChain(chainKey);

  const signer = await getSigner();
  const from = await signer.getAddress();
  const registry = getRegistry(signer, chainKey);
  const value = parseEther(String(amount));

  // Work out gas and fees through a public node ourselves, so MetaMask only
  // has to sign. MetaMask's own estimate on Amoy can fail with an unreadable
  // "could not coalesce error".
  const overrides = { value };
  try {
    const rpc = new JsonRpcProvider(chain.rpcUrls[0], chain.chainId, { staticNetwork: true });
    const readRegistry = new Contract(chain.contractAddress, REGISTRY_ABI, rpc);
    const gas = await readRegistry.donate.estimateGas(ngoWallet, ngoId, cause, { value, from });
    const fee = await rpc.getFeeData();
    // Pad both fees so the tx is not stuck.
    const minTip = parseUnits(chain.minTipGwei, "gwei");
    const tip =
      fee.maxPriorityFeePerGas && fee.maxPriorityFeePerGas > minTip ? fee.maxPriorityFeePerGas : minTip;
    overrides.gasLimit = (gas * 12n) / 10n;
    overrides.maxPriorityFeePerGas = tip;
    overrides.maxFeePerGas = (fee.maxFeePerGas || fee.gasPrice || tip) * 2n + tip;
  } catch (estimateErr) {
    // Fall back to MetaMask's own estimate.
    console.warn("[DonateLink] public-node gas estimate failed", estimateErr);
  }

  let tx;
  try {
    tx = await registry.donate(ngoWallet, ngoId, cause, overrides);
  } catch (err) {
    console.error("[DonateLink] donate() failed", err);
    throw err;
  }
  const receipt = await tx.wait(1);

  // Pull the on-chain donation id straight out of the emitted event.
  let onchainId = null;
  for (const log of receipt.logs) {
    try {
      const parsed = registry.interface.parseLog(log);
      if (parsed?.name === "DonationRecorded") {
        onchainId = Number(parsed.args.id);
        break;
      }
    } catch {
      // Not one of our events — ignore.
    }
  }

  return { hash: receipt.hash, from, onchainId, contractAddress: chain.contractAddress };
}
