import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { fetchMe } from "@/services/learning";

const AuthContext = createContext();

async function loadProfile(uid) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, role")
    .eq("id", uid)
    .maybeSingle();
  if (!error && data) return data;
  return fetchMe();
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [profileFor, setProfileFor] = useState(null); // user id the profile was loaded for

  // Role (student / admin) comes from the `profiles` table. It is read straight from Supabase
  // (row level security lets each user read their own row), so admin access works even when
  // the Python backend is not running; the backend is only asked if that read fails.
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const uid = user.id;
    loadProfile(uid)
      .then((p) => active && setProfile(p))
      .catch(() => active && setProfile(null))
      .finally(() => active && setProfileFor(uid));
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    let mounted = true;


    const initAuth = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();


        // No session found
        if (!session) {
          if (mounted) {
            setSession(null);
            setUser(null);
            setLoading(false);
          }
          return;
        }


        // Verify user still exists in Supabase
        const {
          data: { user },
          error,
        } = await supabase.auth.getUser();


        // User deleted or session invalid
        if (error || !user) {
          await supabase.auth.signOut();

          if (mounted) {
            setSession(null);
            setUser(null);
            setLoading(false);
          }

          return;
        }


        // Valid session
        if (mounted) {
          setSession(session);
          setUser(user);
          setLoading(false);
        }


      } catch (error) {
        console.error("Auth initialization error:", error.message);

        if (mounted) {
          setSession(null);
          setUser(null);
          setLoading(false);
        }
      }
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      async (_event, session) => {

        if (!mounted) return;


        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);

      }
    );


    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);



  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isAuthenticated: !!user,
        profile: user && profileFor === user.id ? profile : null,
        profileLoading: !!user && profileFor !== user.id,
        isAdmin: !!user && profileFor === user.id && profile?.role === "admin",
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}