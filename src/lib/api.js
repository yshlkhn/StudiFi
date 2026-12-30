import { supabase } from "@/lib/supabaseClient";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");

/** Call the StudiFi Flask backend with the current Supabase session token. */
export async function api(path, { method = "GET", body } = {}) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;

    let res;
    try {
        res = await fetch(`${API_URL}${path}`, {
            method,
            headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
    } catch {
        throw new Error("Can't reach the StudiFi server. Is the backend running?");
    }

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
        const message = payload.error || `Request failed (${res.status})`;
        const err = new Error(payload.detail ? `${message} (${payload.detail})` : message);
        err.status = res.status;
        throw err;
    }
    return payload;
}
