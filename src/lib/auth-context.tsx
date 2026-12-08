import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { AppRole, IdentitySubmission, Profile } from "@/types/database";

interface UnlockedStages {
  identity: boolean;
  questionnaire: boolean;
  location: boolean;
  properties: boolean;
}

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  roles: AppRole[];
  identitySubmission: IdentitySubmission | null;
  requireVerifiedIdForBrowsing: boolean;
  isEmailVerified: boolean;
  isIdentityVerified: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBuyerCapable: boolean;
  isSellerCapable: boolean;
  canBrowseProperties: boolean;
  buyerCompleted: boolean;
  sellerCompleted: boolean;
  locationCompleted: boolean;
  unlocked: UnlockedStages;
  nextStepRoute: string;
  refreshUserData: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [identitySubmission, setIdentitySubmission] = useState<IdentitySubmission | null>(null);
  const [requireVerifiedIdForBrowsing, setRequireVerifiedIdForBrowsing] = useState<boolean>(true);
  const [buyerCompleted, setBuyerCompleted] = useState<boolean>(false);
  const [sellerCompleted, setSellerCompleted] = useState<boolean>(false);
  const [locationCompleted, setLocationCompleted] = useState<boolean>(false);

  const loadUserRecords = useCallback(async (userId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const [profileRes, rolesRes, idSubRes, settingRes, buyerRes, sellerRes, locRes] =
      await Promise.all([
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        supabase
          .from("user_roles")
          .select("revoked_at, roles!inner(code)")
          .eq("user_id", userId)
          .is("revoked_at", null),
        supabase
          .from("identity_submissions")
          .select("*")
          .eq("user_id", userId)
          .order("submitted_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("app_settings")
          .select("value_json")
          .eq("key", "require_verified_id_for_browsing")
          .maybeSingle(),
        supabase.from("buyer_profiles").select("user_id").eq("user_id", userId).maybeSingle(),
        supabase.from("seller_profiles").select("user_id").eq("user_id", userId).maybeSingle(),
        supabase.from("user_locations").select("user_id").eq("user_id", userId).maybeSingle(),
      ]);

    setBuyerCompleted(Boolean(buyerRes.data));
    setSellerCompleted(Boolean(sellerRes.data));
    setLocationCompleted(Boolean(locRes.data));

    const rawProfile = (profileRes.data as Profile | null) ?? null;
    if (rawProfile && !rawProfile.full_legal_name && rawProfile.display_name) {
      rawProfile.full_legal_name = rawProfile.display_name;
    }
    setProfile(rawProfile);

    const roleRows = (rolesRes.data as Array<{ roles?: { code?: AppRole } | Array<{ code?: AppRole }> }> | null) ?? [];
    const parsedRoles: AppRole[] = [];
    for (const row of roleRows) {
      if (Array.isArray(row.roles)) {
        for (const r of row.roles) {
          if (r.code) parsedRoles.push(r.code);
        }
      } else if (row.roles?.code) {
        parsedRoles.push(row.roles.code);
      }
    }
    setRoles(parsedRoles);
    setIdentitySubmission((idSubRes.data as IdentitySubmission | null) ?? null);

    const enabledVal = (settingRes.data?.value_json as { enabled?: unknown } | undefined)?.enabled;
    setRequireVerifiedIdForBrowsing(typeof enabledVal === "boolean" ? enabledVal : true);
  }, []);

  const refreshUserData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    setSession(data.session ?? null);
    if (data.session?.user) {
      await loadUserRecords(data.session.user.id);
    } else {
      setProfile(null);
      setRoles([]);
      setIdentitySubmission(null);
      setBuyerCompleted(false);
      setSellerCompleted(false);
      setLocationCompleted(false);
    }
  }, [loadUserRecords]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const currentSession = data.session ?? null;
      setSession(currentSession);
      if (currentSession?.user) {
        await loadUserRecords(currentSession.user.id);
      }
      if (active) setLoading(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        loadUserRecords(nextSession.user.id).finally(() => {
          if (active) setLoading(false);
        });
      } else {
        setProfile(null);
        setRoles([]);
        setIdentitySubmission(null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadUserRecords]);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setRoles([]);
    setIdentitySubmission(null);
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const user = session?.user ?? null;
    const isEmailVerified = Boolean(user?.email_confirmed_at);
    const isIdentityVerified = identitySubmission?.status === "verified";
    const isSuperAdmin = roles.includes("super_admin");
    const isAdmin = isSuperAdmin || roles.includes("admin");
    const isBuyerCapable =
      profile?.account_type === "buyer" || profile?.account_type === "both";
    const isSellerCapable =
      profile?.account_type === "seller" || profile?.account_type === "both";

    const questionnaireCompleted =
      (!isBuyerCapable || buyerCompleted) && (!isSellerCapable || sellerCompleted);

    const unlocked: UnlockedStages = {
      identity: isEmailVerified,
      questionnaire: isEmailVerified && isIdentityVerified,
      location: isEmailVerified && isIdentityVerified && questionnaireCompleted,
      properties:
        isEmailVerified &&
        isIdentityVerified &&
        questionnaireCompleted &&
        (!isBuyerCapable || locationCompleted),
    };

    let nextStepRoute = "/onboarding/identity";
    if (!unlocked.questionnaire) {
      nextStepRoute = "/onboarding/identity";
    } else if (!questionnaireCompleted) {
      nextStepRoute = isBuyerCapable && !buyerCompleted ? "/onboarding/buyer" : "/onboarding/seller";
    } else if (isBuyerCapable && !locationCompleted) {
      nextStepRoute = "/onboarding/location";
    } else if (isBuyerCapable) {
      nextStepRoute = "/properties";
    } else {
      nextStepRoute = "/dashboard";
    }

    const canBrowseProperties =
      Boolean(user) &&
      (isAdmin ||
        (unlocked.properties &&
          isBuyerCapable &&
          (!requireVerifiedIdForBrowsing || isIdentityVerified)));

    return {
      configured: isSupabaseConfigured,
      loading,
      session,
      user,
      profile,
      roles,
      identitySubmission,
      requireVerifiedIdForBrowsing,
      isEmailVerified,
      isIdentityVerified,
      isAdmin,
      isSuperAdmin,
      isBuyerCapable,
      isSellerCapable,
      canBrowseProperties,
      buyerCompleted,
      sellerCompleted,
      locationCompleted,
      unlocked,
      nextStepRoute,
      refreshUserData,
      signOut,
    };
  }, [
    session,
    loading,
    profile,
    roles,
    identitySubmission,
    requireVerifiedIdForBrowsing,
    buyerCompleted,
    sellerCompleted,
    locationCompleted,
    refreshUserData,
    signOut,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
