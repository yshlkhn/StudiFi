import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { FolderOpen, Brain, Database, FileText, ChevronRight, Flame, Send, AlertCircle, ShieldCheck } from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, BarChart, Bar, Cell, CartesianGrid, } from "recharts";
import { useAuth } from "@/context/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { fetchDashboard, toDate } from "@/services/dashboard";

const formatTimeAgo = (date) => {
    if (!date) return "";

    const created = date instanceof Date ? date : toDate(date);
    const now = new Date();

    const diffMs = now - created;
    const seconds = Math.floor(diffMs / 1000);

    if (seconds < 60) return "Just now";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;

    return created.toLocaleDateString();
};

const masteryFill = (m) => (m < 45 ? "#c23c3a" : m < 75 ? "#efa943" : "#4fbf8b");

/** Semicircle "study meter" — the page's one signature element. */
function StudyMeter({ percent = 68, label = "of goal" }) {
    const cx = 70, cy = 72, r = 54;
    const track = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
    const len = Math.PI * r;
    const offset = len * (1 - percent / 100);

    const needleAngleDeg = 180 - (percent / 100) * 180;
    const needleRad = (needleAngleDeg * Math.PI) / 180;
    const nx = cx + (r - 14) * Math.cos(needleRad);
    const ny = cy - (r - 14) * Math.sin(needleRad);

    const ticks = [0, 25, 50, 75, 100].map((t) => {
        const a = (180 - (t / 100) * 180) * (Math.PI / 180);
        const inner = r + 4;
        const outer = r + 10;
        return {
            t,
            x1: cx + inner * Math.cos(a),
            y1: cy - inner * Math.sin(a),
            x2: cx + outer * Math.cos(a),
            y2: cy - outer * Math.sin(a),
        };
    });

    return (
        <svg width="140" height="92" viewBox="0 0 140 92" className="shrink-0 overflow-visible">
            {ticks.map((tk) => (
                <line
                    key={tk.t}
                    x1={tk.x1} y1={tk.y1} x2={tk.x2} y2={tk.y2}
                    stroke="rgba(255,255,255,0.25)" strokeWidth="1.5"
                />
            ))}
            <path d={track} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="9" strokeLinecap="round" />
            <path
                d={track} fill="none" stroke="#efa943" strokeWidth="9" strokeLinecap="round"
                strokeDasharray={len} strokeDashoffset={offset}
                style={{ transition: "stroke-dashoffset 800ms ease" }}
            />
            <circle cx={cx} cy={cy} r="4" fill="#efa943" />
            <line
                x1={cx} y1={cy} x2={nx} y2={ny}
                stroke="#f5f3ee" strokeWidth="2.5" strokeLinecap="round"
                style={{ transition: "all 800ms ease" }}
            />
            <text x={cx} y={cy - 20} textAnchor="middle" fontSize="22" fontWeight="700" fill="#f5f3ee">
                {percent}%
            </text>
            <text x={cx} y={cy - 4} textAnchor="middle" fontSize="10" fill="rgba(245,243,238,0.55)">
                {label}
            </text>
        </svg>
    );
}

function Eyebrow({ children }) {
    return (
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-brand-secondary/80 mb-1">
            {children}
        </p>
    );
}

export default function Dashboard() {

    const navigate = useNavigate();

    const { user, loading: loadingUser } = useAuth();

    const firstName = loadingUser
        ? ""
        : user?.user_metadata?.full_name?.split(" ")[0] ||
        user?.email?.split("@")[0] ||
        "Student";

    const { isAdmin } = useAuth();

    const { data, isLoading, isError, error } = useQuery({
        queryKey: ["dashboard", user?.id],
        queryFn: () => fetchDashboard(user.id),
        enabled: Boolean(user?.id),
        staleTime: 1000 * 30,
        refetchOnWindowFocus: true,
    });

    const recentFolders = data?.recentFolders ?? [];
    const foldersLoading = isLoading;
    const foldersError = isError;
    const meterPercent = data?.overallMastery != null ? Math.round(data.overallMastery * 100) : 0;
    const weakest = data?.weakestTopics?.[0];

    let heroLine = "Loading your progress…";
    if (data) {
        if (data.stats.documents === 0) {
            heroLine = "Upload your notes to a folder to get started. Your tutor and adaptive quizzes are built from them.";
        } else if (data.stats.quizzesCompleted === 0) {
            heroLine = `You have ${data.stats.documents} document${data.stats.documents === 1 ? "" : "s"} uploaded. Take your first adaptive quiz to see your mastery here.`;
        } else if (weakest) {
            heroLine = `${data.week.quizzes} quiz${data.week.quizzes === 1 ? "" : "zes"} this week. Your weakest topic is ${weakest.topic} at ${weakest.mastery}%, so a short quiz there will help most.`;
        } else {
            heroLine = `${data.week.quizzes} quiz${data.week.quizzes === 1 ? "" : "zes"} completed this week.`;
        }
    }

    const continueTarget = data?.unfinishedQuiz
        ? `/quizes/${data.unfinishedQuiz.id}`
        : weakest
            ? `/quizes?folder=${weakest.folderId}`
            : data?.stats.documents
                ? "/quizes"
                : "/myfolders";

    const stats = data ? [
        { label: "Documents", value: data.stats.documents, sub: `+${data.stats.filesThisWeek} this week`, icon: FileText },
        { label: "Ready for AI", value: data.stats.indexed, sub: `of ${data.stats.documents} indexed`, icon: Database },
        { label: "Quizzes taken", value: data.stats.quizzesCompleted, sub: data.stats.avgScore != null ? `${data.stats.avgScore}% avg score` : "none yet", icon: Brain },
        { label: "Study streak", value: data.stats.streak, sub: data.stats.streak === 1 ? "day" : "days running", icon: Flame },
    ] : [];

    return (
        <div className="relative min-h-full bg-brand-primary">
            {/* layered background: base gradient + soft brand glows + faint ruled texture */}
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

            {/* ── Main content ──────────────────────────────────────── */}
            <main className="relative z-10 px-5 py-6 lg:px-12 lg:py-10 max-w-340 mx-auto w-full">
                {/* hero */}
                <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                    className="grid grid-cols-1 lg:grid-cols-[1fr_auto] items-center gap-8 mb-12 pb-10 border-b border-white/[0.07]"
                >
                    <div>
                        <Eyebrow>Welcome back</Eyebrow>
                        <h1
                            className="text-[28px] sm:text-[36px] leading-[1.1] font-extrabold text-white mb-3 tracking-tight"
                            style={{ fontFamily: "var(--font-plus-jakarta)" }}
                        >
                            {loadingUser ? "Getting your workspace ready…" : (
                                <>Pick up where you left off,<br className="hidden sm:block" /> {firstName}.</>
                            )}
                        </h1>
                        <p className="text-[14px] text-white/50 max-w-md leading-relaxed">
                            {heroLine}
                        </p>
                        <div className="mt-5 flex flex-wrap items-center gap-5">
                            <button
                                onClick={() => navigate(continueTarget)}
                                className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-brand-secondary hover:gap-2.5 transition-all cursor-pointer"
                            >
                                {data?.unfinishedQuiz ? "Finish your quiz" : "Continue studying"} <ChevronRight className="w-4 h-4" />
                            </button>
                            {isAdmin && (
                                <Link to="/admin" className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-white/70 hover:text-white transition">
                                    <ShieldCheck className="w-4 h-4" /> Admin dashboard
                                </Link>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-5 self-stretch lg:self-auto">
                        <StudyMeter percent={meterPercent} label={data?.overallMastery != null ? "avg mastery" : "no quizzes yet"} />
                        <div className="hidden sm:block text-[13px] text-white/50 max-w-27.5 border-l border-white/10 pl-5">
                            <span className="block text-white font-semibold text-base">{data?.week.questions ?? 0}</span>
                            questions answered this week
                        </div>
                    </div>
                </motion.div>

                {/* stat rail */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] rounded-xl overflow-hidden mb-10 border border-white/[0.07]">
                    {isError && (
                        <div className="col-span-2 lg:col-span-4 bg-[#0f1e35] p-5 text-[13px] text-red-300">
                            Couldn't load your dashboard: {error?.message}
                        </div>
                    )}
                    {isLoading && [0, 1, 2, 3].map((i) => (
                        <div key={i} className="bg-[#0f1e35] p-5 h-27.5 animate-pulse" />
                    ))}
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

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    {/* left col */}
                    <div className="lg:col-span-2 space-y-8">
                        {/* folders */}
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <Eyebrow>Continue studying</Eyebrow>
                                <Link to="/myfolders" className="text-[12.5px] text-brand-secondary/80 hover:text-brand-secondary font-medium">
                                    View all
                                </Link>
                            </div>
                            <div className="rounded-xl border border-white/[0.07] bg-white/2 divide-y divide-white/6">
                                {foldersLoading ? (
                                    <div className="flex justify-center py-10 text-white/40">
                                        Loading folders...
                                    </div>
                                ) : foldersError ? (
                                    <div className="flex justify-center py-10 text-red-400">
                                        Failed to load folders
                                    </div>
                                ) : recentFolders.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-10 text-center">
                                        <FolderOpen className="w-10 h-10 text-white/20 mb-3" />

                                        <p className="text-sm text-white/60 mb-1">
                                            No folders found
                                        </p>

                                        <p className="text-xs text-white/35 mb-4">
                                            Create your first folder to get started
                                        </p>

                                        <Link
                                            to="/myfolders"
                                            className="text-xs px-4 py-2 rounded-lg bg-brand-secondary text-[#12233d] font-medium hover:bg-[#f5ba65] transition"
                                        >
                                            Go to Folders
                                        </Link>
                                    </div>
                                ) : (
                                    recentFolders.map((f) => (
                                        <div
                                            onClick={() => navigate(`/myfolders/${f.id}`)}
                                            key={f.id}
                                            className="flex items-center gap-4 pl-4 pr-4 py-3.5 hover:bg-white/3 transition-colors cursor-pointer group"
                                        >
                                            <div className="w-1 self-stretch rounded-full bg-brand-secondary/40 group-hover:bg-brand-secondary transition-colors shrink-0" />
                                            <FolderOpen className="w-4 h-4 text-brand-secondary/70 shrink-0" />

                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <p className="text-[13.5px] font-medium text-white/90 truncate">
                                                        {f.name}
                                                    </p>
                                                    <span className="text-[11px] text-white/35 shrink-0 ml-2">
                                                        {f.docs} doc{f.docs === 1 ? "" : "s"} · {f.tested ? `${f.progress}% mastery` : "not quizzed yet"}
                                                    </span>
                                                </div>

                                                <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                                                    <div
                                                        className="h-full rounded-full"
                                                        style={{ width: `${f.progress}%`, background: masteryFill(f.progress) }}
                                                    />
                                                </div>
                                            </div>

                                            <span className="text-[11px] text-white/35 shrink-0 hidden sm:block">
                                                {formatTimeAgo(f.created_at)}
                                            </span>

                                            <ChevronRight className="w-3.5 h-3.5 text-white/25 shrink-0" />
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        {/* quiz performance chart */}
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <Eyebrow>Quiz performance</Eyebrow>
                                <span className="text-[12px] text-white/35">Last 7 days</span>
                            </div>
                            <div className="relative rounded-xl border border-white/[0.07] bg-white/2 p-5 h-52">
                                {data && !data.hasTrend && (
                                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center px-6">
                                        <p className="text-[13px] text-white/60 mb-1">No quizzes completed in the last 7 days</p>
                                        <Link to="/quizes" className="text-[12.5px] text-brand-secondary font-medium">Take an adaptive quiz</Link>
                                    </div>
                                )}
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={data?.trend ?? []} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#efa943" stopOpacity={0.35} />
                                                <stop offset="100%" stopColor="#efa943" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                                        <XAxis dataKey="day" stroke="rgba(255,255,255,0.35)" fontSize={11} tickLine={false} axisLine={false} />
                                        <YAxis domain={[0, 100]} stroke="rgba(255,255,255,0.35)" fontSize={11} tickLine={false} axisLine={false} width={28} />
                                        <Tooltip
                                            formatter={(v, _n, p) => [`${v}% (${p.payload.quizzes} quiz${p.payload.quizzes === 1 ? "" : "zes"})`, "Avg score"]}
                                            contentStyle={{ background: "#0f1e35", border: "1px solid rgba(239,169,67,0.25)", borderRadius: 8, fontSize: 12 }}
                                            labelStyle={{ color: "#efa943" }}
                                        />
                                        <Area type="monotone" dataKey="score" connectNulls stroke="#efa943" strokeWidth={2} fill="url(#scoreFill)" dot={{ r: 3, fill: "#efa943" }} />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    </div>

                    {/* right col */}
                    <div className="space-y-8">
                        {/* AI chat launcher */}
                        <div>
                            <Eyebrow>Ask StudiFi</Eyebrow>
                            <div className="rounded-xl border border-brand-secondary/25 bg-linear-to-b from-brand-secondary/6 to-transparent p-4">
                                <p className="text-[12.5px] text-white/50 mb-3 leading-relaxed">
                                    Chat with your uploaded notes for grounded, instant answers.
                                </p>
                                <form
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        const q = new FormData(e.currentTarget).get("q")?.toString().trim();
                                        navigate(q ? `/tutor?q=${encodeURIComponent(q)}` : "/tutor");
                                    }}
                                    className="flex items-center gap-2 bg-[#0f1e35] border border-white/10 focus-within:border-brand-secondary/40 rounded-lg px-3 py-2.5 transition-colors"
                                >
                                    <input
                                        id="name"
                                        name="q"
                                        autoComplete="off"
                                        placeholder="Explain binary search trees…"
                                        className="bg-transparent outline-none text-[13px] text-white placeholder:text-white/25 w-full"
                                    />
                                    <button type="submit" aria-label="Ask" className="p-1.5 rounded-md bg-brand-secondary text-[#12233d] shrink-0">
                                        <Send className="w-3.5 h-3.5" />
                                    </button>
                                </form>
                            </div>
                        </div>

                        {/* topic distribution */}
                        <div>
                            <Eyebrow>Topics to review</Eyebrow>
                            <div className="relative rounded-xl border border-white/[0.07] bg-white/2 p-4 h-44">
                                {data && data.weakestTopics.length === 0 && (
                                    <div className="absolute inset-0 z-10 flex items-center justify-center text-center px-6 text-[12.5px] text-white/50">
                                        Your topic mastery appears here after your first quiz.
                                    </div>
                                )}
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={data?.weakestTopics ?? []} layout="vertical" margin={{ left: -10 }}>
                                        <XAxis type="number" domain={[0, 100]} hide />
                                        <YAxis dataKey="topic" type="category" stroke="rgba(255,255,255,0.45)" fontSize={11} tickLine={false} axisLine={false} width={78} />
                                        <Tooltip
                                            cursor={{ fill: "rgba(255,255,255,0.03)" }}
                                            formatter={(v, _n, p) => [`${v}% mastery`, p.payload.folderName]}
                                            contentStyle={{ background: "#0f1e35", border: "1px solid rgba(239,169,67,0.25)", borderRadius: 8, fontSize: 12 }}
                                        />
                                        <Bar dataKey="mastery" radius={[0, 5, 5, 0]} barSize={10}>
                                            {(data?.weakestTopics ?? []).map((t) => (
                                                <Cell key={t.folderId + t.topic} fill={masteryFill(t.mastery)} />
                                            ))}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>

                        {/* recent activity */}
                        <div>
                            <Eyebrow>Recent activity</Eyebrow>
                            <div className="rounded-xl border border-white/[0.07] bg-white/2 p-4 space-y-3.5">
                                {data && data.activity.length === 0 && (
                                    <p className="text-[12.5px] text-white/45">Nothing yet. Upload a file or take a quiz.</p>
                                )}
                                {(data?.activity ?? []).map((a, i) => {
                                    const body = (
                                        <>
                                            {a.flag ? (
                                                <AlertCircle className="w-3.5 h-3.5 text-brand-accent mt-0.5 shrink-0" />
                                            ) : (
                                                <div className="w-1.5 h-1.5 rounded-full bg-brand-secondary mt-1.5 shrink-0" />
                                            )}
                                            <div className="min-w-0">
                                                <p className={`text-[12.5px] leading-snug wrap-break-word ${a.flag ? "text-brand-accent/90" : "text-white/70"}`}>
                                                    {a.text}
                                                </p>
                                                <p className="text-[11px] text-white/30 mt-0.5">{formatTimeAgo(a.at)}</p>
                                            </div>
                                        </>
                                    );
                                    return a.href ? (
                                        <Link key={i} to={a.href} className="flex items-start gap-2.5 hover:opacity-80 transition">{body}</Link>
                                    ) : (
                                        <div key={i} className="flex items-start gap-2.5">{body}</div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>

            </main>
        </div>
    );
}
