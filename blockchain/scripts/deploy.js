const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const network = hre.network.name;
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  const symbol = network === "sepolia" ? "ETH" : "POL";

  console.log(`Network  : ${network}`);
  console.log(`Deployer : ${deployer.address}`);
  console.log(`Balance  : ${hre.ethers.formatEther(balance)} ${symbol}`);

  if (balance === 0n) {
    throw new Error(`Deployer has 0 ${symbol}. Fund it from a ${network} faucet first.`);
  }

  const registry = await hre.ethers.deployContract("DonationRegistry");
  await registry.waitForDeployment();
  const address = await registry.getAddress();

  console.log(`\nDonationRegistry deployed to: ${address}`);
  if (network === "amoy") {
    console.log(`Explorer: https://amoy.polygonscan.com/address/${address}`);
  } else if (network === "sepolia") {
    console.log(`Explorer: https://sepolia.etherscan.io/address/${address}`);
  }

  // Publish the ABI + address into the Next.js app so the frontend can import it.
  const artifact = await hre.artifacts.readArtifact("DonationRegistry");
  const outDir = path.join(__dirname, "..", "..", "utils", "contract");
  fs.mkdirSync(outDir, { recursive: true });
  // Each chain gets its own file so deploying one never overwrites the other.
  const fileName = network === "sepolia" ? "DonationRegistry.sepolia.json" : "DonationRegistry.json";
  fs.writeFileSync(
    path.join(outDir, fileName),
    JSON.stringify({ address, network, abi: artifact.abi }, null, 2)
  );
  console.log(`ABI written to utils/contract/${fileName}`);
  console.log(`\nNow set this in .env.local and Vercel:`);
  const envName = network === "sepolia" ? "NEXT_PUBLIC_SEPOLIA_CONTRACT_ADDRESS" : "NEXT_PUBLIC_DONATION_CONTRACT_ADDRESS";
  console.log(`${envName}=${address}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
