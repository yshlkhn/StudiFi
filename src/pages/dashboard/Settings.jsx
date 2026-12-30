import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "react-toastify";
import {
    CalendarDays, Check, Eye, EyeOff, KeyRound, Loader2, Lock, LogOut, Mail, ShieldCheck, User,
} from "lucide-react";

import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/context/AuthContext";
import { PageShell, PageHeader, Panel } from "@/components/learning/ui";
import { ghostBtn, primaryBtn } from "@/components/learning/format";

// same rules as the sign-up page
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
const RULES = [
    { label: "At least 8 characters", test: (p) => p.length >= 8 },
    { label: "An uppercase letter", test: (p) => /[A-Z]/.test(p) },
    { label: "A lowercase letter", test: (p) => /[a-z]/.test(p) },
    { label: "A number", test: (p) => /\d/.test(p) },
    { label: "A special character (@$!%*?&)", test: (p) => /[@$!%*?&]/.test(p) },
];

const inputClass =
    "w-full rounded-lg bg-[#0f1e35] border border-white/10 focus:border-brand-secondary/40 px-3 py-2.5 text-[13px] text-white outline-none placeholder:text-white/25 transition-colors disabled:opacity-50";

function SectionTitle({ icon: Icon, title, text }) {
    return (
        <div className="mb-5">
            <div className="flex items-center gap-2 mb-1">
                <Icon className="w-4 h-4 text-brand-secondary" />
                <h2 className="text-[15px] font-semibold text-white">{title}</h2>
            </div>
            {text && <p className="text-[12.5px] text-white/45 leading-relaxed">{text}</p>}
        </div>
    );
}

function Field({ label, children }) {
    return (
        <label className="block mb-4">
            <span className="block text-[11px] font-semibold tracking-[0.12em] uppercase text-white/40 mb-1.5">
                {label}
            </span>
            {children}
        </label>
    );
}

export default function Settings() {
    const navigate = useNavigate();
    const { user, isAdmin } = useAuth();

    // ---- profile ----
    const currentName = user?.user_metadata?.full_name?.trim() || "";
    const [name, setName] = useState(currentName);
    const [savingName, setSavingName] = useState(false);
    const nameChanged = name.trim() !== currentName && name.trim().length > 0;

    const saveName = async (e) => {
        e.preventDefault();
        if (!nameChanged) return;
        setSavingName(true);
        const { error } = await supabase.auth.updateUser({ data: { full_name: name.trim() } });
        setSavingName(false);
        if (error) toast.error(error.message);
        else toast.success("Name updated");
    };

    // ---- password ----
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [savingPassword, setSavingPassword] = useState(false);
    const passed = RULES.filter((r) => r.test(password)).length;

    const changePassword = async (e) => {
        e.preventDefault();
        if (!STRONG_PASSWORD.test(password)) {
            toast.error("Password must be 8+ characters with uppercase, lowercase, a number and a special character.");
            return;
        }
        if (password !== confirm) {
            toast.error("The two passwords do not match.");
            return;
        }
        setSavingPassword(true);
        const { error } = await supabase.auth.updateUser({ password });
        setSavingPassword(false);
        if (error) {
            toast.error(error.message);
            return;
        }
        toast.success("Password updated");
        setPassword("");
        setConfirm("");
    };

    // ---- sign out ----
    const signOut = async () => {
        await supabase.auth.signOut();
        navigate("/login");
    };

    const initial = (currentName || user?.email || "?").charAt(0).toUpperCase();
    const memberSince = user?.created_at
        ? new Date(user.created_at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
        : "—";

    return (
        <PageShell>
            <PageHeader
                eyebrow="Account"
                title="Settings"
                subtitle="Manage your profile, keep your account secure and see how StudiFi handles your study data."
            />

            {/* profile summary */}
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
                <Panel className="p-5 mb-6 flex flex-col sm:flex-row sm:items-center gap-5">
                    <div className="w-14 h-14 rounded-full bg-brand-secondary/15 border border-brand-secondary/30 text-brand-secondary text-xl font-bold flex items-center justify-center shrink-0">
                        {initial}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[17px] font-semibold text-white truncate">{currentName || "Student"}</p>
                        <p className="text-[13px] text-white/50 truncate">{user?.email}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold px-2.5 py-1 rounded-md border border-brand-secondary/25 bg-brand-secondary/10 text-brand-secondary">
                            <ShieldCheck className="w-3.5 h-3.5" /> {isAdmin ? "Admin" : "Student"}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-white/50 px-2.5 py-1 rounded-md border border-white/10">
                            <CalendarDays className="w-3.5 h-3.5" /> Member since {memberSince}
                        </span>
                    </div>
                </Panel>
            </motion.div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* profile form */}
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.05 }}>
                    <Panel className="p-5 h-full">
                        <SectionTitle icon={User} title="Profile" text="Your name is shown on your dashboard and in the sidebar." />
                        <form onSubmit={saveName}>
                            <Field label="Full name">
                                <input
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Your name"
                                    maxLength={80}
                                    className={inputClass}
                                />
                            </Field>
                            <Field label="Email">
                                <div className="relative">
                                    <Mail className="w-3.5 h-3.5 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input value={user?.email || ""} disabled className={`${inputClass} pl-9`} />
                                </div>
                                <span className="block text-[11.5px] text-white/35 mt-1.5">Your email is your login and cannot be changed here.</span>
                            </Field>
                            <button type="submit" disabled={!nameChanged || savingName} className={primaryBtn}>
                                {savingName ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : "Save changes"}
                            </button>
                        </form>
                    </Panel>
                </motion.div>

                {/* password form */}
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.1 }}>
                    <Panel className="p-5 h-full">
                        <SectionTitle icon={KeyRound} title="Change password" text="Choose a strong password you don't use anywhere else." />
                        <form onSubmit={changePassword} noValidate>
                            <Field label="New password">
                                <div className="relative">
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        autoComplete="new-password"
                                        placeholder="New password"
                                        className={`${inputClass} pr-10`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((s) => !s)}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white cursor-pointer"
                                    >
                                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </div>
                            </Field>

                            {password && (
                                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mb-4">
                                    {RULES.map((r) => {
                                        const ok = r.test(password);
                                        return (
                                            <li key={r.label} className={`flex items-center gap-1.5 text-[11.5px] ${ok ? "text-emerald-300" : "text-white/35"}`}>
                                                <Check className={`w-3 h-3 ${ok ? "opacity-100" : "opacity-30"}`} /> {r.label}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}

                            <Field label="Confirm new password">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    value={confirm}
                                    onChange={(e) => setConfirm(e.target.value)}
                                    autoComplete="new-password"
                                    placeholder="Repeat the new password"
                                    className={inputClass}
                                />
                                {confirm && confirm !== password && (
                                    <span className="block text-[11.5px] text-red-300 mt-1.5">The passwords do not match yet.</span>
                                )}
                            </Field>

                            <button
                                type="submit"
                                disabled={savingPassword || passed < RULES.length || password !== confirm}
                                className={primaryBtn}
                            >
                                {savingPassword ? <><Loader2 className="w-4 h-4 animate-spin" /> Updating…</> : "Update password"}
                            </button>
                        </form>
                    </Panel>
                </motion.div>
            </div>

            {/* data & privacy + sign out */}
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.15 }}>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                    <Panel className="p-5 lg:col-span-2">
                        <SectionTitle icon={Lock} title="Your data and privacy" />
                        <ul className="space-y-2.5">
                            {[
                                "Your folders and uploaded files are private. Only you can open them.",
                                "Answers, summaries and quizzes are generated only from the material you upload.",
                                "Your tutor and document chats are saved privately so you can continue them next time you log in.",
                                "Your quiz results and topic mastery are used to personalise your next quizzes.",
                            ].map((t) => (
                                <li key={t} className="flex gap-2.5 text-[12.5px] text-white/60 leading-relaxed">
                                    <Check className="w-3.5 h-3.5 text-emerald-300 mt-0.5 shrink-0" /> {t}
                                </li>
                            ))}
                        </ul>
                    </Panel>

                    <Panel className="p-5 flex flex-col">
                        <SectionTitle icon={LogOut} title="Session" text="Sign out of StudiFi on this device." />
                        <button type="button" onClick={signOut} className={`${ghostBtn} mt-auto hover:border-red-400/40 hover:text-red-300`}>
                            <LogOut className="w-4 h-4" /> Sign out
                        </button>
                    </Panel>
                </div>
            </motion.div>
        </PageShell>
    );
}