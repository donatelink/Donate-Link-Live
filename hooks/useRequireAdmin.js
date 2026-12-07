import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import supabase from "@/utils/supabase";

// Lets a page render only for a signed-in admin. Signed-out visitors go to the
// login page; any other role goes back to the home page. Returns true once the
// signed-in user is confirmed as an admin.
export default function useRequireAdmin() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/auth/login");
        return;
      }
      const { data: profile } = await supabase
        .from("users")
        .select("role")
        .eq("id", session.user.id)
        .maybeSingle();
      if (!active) return;
      if (profile?.role !== "admin") {
        router.replace("/");
        return;
      }
      setAllowed(true);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  return allowed;
}
