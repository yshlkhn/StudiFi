import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { masteryColor } from "./format";


/** Page background + content column, same as the Dashboard page. */
export function PageShell({ children, wide = false }) {
    return (
        <div className="relative min-h-full bg-brand-primary">
            <div className="pointer-events-none fixed inset-0 z-0">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#22375c,#12233d_60%)]" />
                <div className="absolute -top-24 right-[-10%] w-130 h-130 rounded-full bg-[#efa943]/8 blur-[130px]" />
                <div className="absolute bottom-[-15%] left-[10%] w-105 h-105 rounded-full bg-[#c23c3a]/6 blur-[130px]" />
                <div
                    className="absolute inset-0 opacity-[0.05]"
                    style={{
                        backgroundImage:
                            "linear-gradient(rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.4) 1px, transparent 1px)",
                        backgroundSize: "42px 42px",
                        maskImage: "radial-gradient(ellipse at top, black, transparent 75%)",
                        WebkitMaskImage: "radial-gradient(ellipse at top, black, transparent 75%)",
                    }}
                />
            </div>
            <main className={`relative z-10 px-5 py-6 lg:px-12 lg:py-10 mx-auto w-full ${wide ? "max-w-340" : "max-w-260"}`}>
                {children}
            </main>
        </div>
    );
}

export function Eyebrow({ children }) {
    return (
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-brand-secondary/80 mb-1">
            {children}
        </p>
    );
}

export function PageHeader({ eyebrow, title, subtitle, action }) {
    return (
        <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-6 border-b border-white/[0.07]"
        >
            <div>
                <Eyebrow>{eyebrow}</Eyebrow>
                <h1
                    className="text-[26px] sm:text-[32px] leading-[1.1] font-extrabold text-white tracking-tight"
                    style={{ fontFamily: "var(--font-plus-jakarta)" }}
                >
                    {title}
                </h1>
                {subtitle && <p className="text-[14px] text-white/50 max-w-xl leading-relaxed mt-2">{subtitle}</p>}
            </div>
            {action}
        </motion.div>
    );
}

export function Panel({ children, className = "" }) {
    return <div className={`rounded-xl border border-white/[0.07] bg-white/2 ${className}`}>{children}</div>;
}

/** Stat rail like the Dashboard: tiles separated by 1px gaps. */
export function StatRail({ stats }) {
    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] rounded-xl overflow-hidden mb-10 border border-white/[0.07]">
            {stats.map((s, i) => {
                const Icon = s.icon;
                return (
                    <motion.div
                        key={s.label}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.4, delay: i * 0.06 }}
                        className="bg-[#0f1e35] p-5"
                    >
                        <div className="flex items-center justify-between mb-4">
                            <Icon className="w-4 h-4 text-brand-secondary" />
                            <span className="text-[10px] uppercase tracking-wider text-white/30">{s.sub}</span>
                        </div>
                        <p className="text-[26px] font-bold text-white leading-none mb-1.5">{s.value}</p>
                        <p className="text-[12.5px] text-white/45">{s.label}</p>
                    </motion.div>
                );
            })}
        </div>
    );
}



export function MasteryBar({ value, before }) {
    const pct = Math.round((value ?? 0) * 100);
    return (
        <div className="relative h-1.5 rounded-full bg-white/10 overflow-hidden">
            {before != null && (
                <div className="absolute inset-y-0 left-0 bg-white/20" style={{ width: `${Math.round(before * 100)}%` }} />
            )}
            <div
                className="relative h-full rounded-full transition-[width] duration-700"
                style={{ width: `${pct}%`, background: masteryColor(value) }}
            />
        </div>
    );
}

const DIFF_STYLES = {
    easy: "text-emerald-300 bg-emerald-400/10 border-emerald-400/20",
    medium: "text-brand-secondary bg-brand-secondary/10 border-brand-secondary/20",
    hard: "text-red-300 bg-brand-accent/15 border-brand-accent/30",
};

export function DifficultyBadge({ level }) {
    return (
        <span className={`text-[10.5px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-md border ${DIFF_STYLES[level] || ""}`}>
            {level}
        </span>
    );
}

export function Loading({ text = "Loading…" }) {
    return (
        <div className="flex items-center justify-center gap-2 py-16 text-white/45 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" /> {text}
        </div>
    );
}

export function ErrorNote({ error }) {
    return (
        <div className="rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-3 text-[13px] text-red-300">
            {error?.message || String(error)}
        </div>
    );
}

export function EmptyState({ icon: Icon, title, text, action }) {
    return (
        <div className="flex flex-col items-center justify-center py-12 text-center">
            {Icon && <Icon className="w-10 h-10 text-white/20 mb-3" />}
            <p className="text-sm text-white/60 mb-1">{title}</p>
            {text && <p className="text-xs text-white/35 mb-4 max-w-xs">{text}</p>}
            {action}
        </div>
    );
}




