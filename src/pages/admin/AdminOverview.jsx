import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Brain, FileText, Target, Users, ChevronRight } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";

import { fetchAdminOverview } from "@/services/learning";
import AdminNav from "./AdminNav";
import {
    PageShell, PageHeader, Panel, Eyebrow, StatRail, Loading, ErrorNote, MasteryBar,
} from "@/components/learning/ui";
import { masteryColor, tooltipStyle, scoreColor } from "@/components/learning/format";

const DIST_COLORS = { "Needs work": "#c23c3a", Developing: "#efa943", Mastered: "#4fbf8b" };

export default function AdminOverview() {
    const { data, isLoading, isError, error } = useQuery({
        queryKey: ["admin", "overview"],
        queryFn: fetchAdminOverview,
        refetchInterval: 60_000,
    });

    return (
        <PageShell wide>
            <PageHeader eyebrow="Admin" title="Learning dashboard" subtitle="How students are progressing across all courses and adaptive quizzes." />
            <AdminNav />
            {isLoading ? <Loading /> : isError ? <ErrorNote error={error} /> : (
                <>
                    <StatRail
                        stats={[
                            { label: "Students", value: data.stats.students, sub: `${data.stats.active_students_7d} active 7d`, icon: Users },
                            { label: "Quizzes completed", value: data.stats.quizzes_completed, sub: "all time", icon: Brain },
                            { label: "Average score", value: data.stats.avg_percent != null ? `${Math.round(data.stats.avg_percent)}%` : "—", sub: "all quizzes", icon: Target },
                            { label: "Documents indexed", value: data.stats.documents_indexed, sub: "for RAG", icon: FileText },
                        ]}
                    />

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                        <div className="lg:col-span-2 space-y-8">
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <Eyebrow>Quizzes completed per day</Eyebrow>
                                    <span className="text-[12px] text-white/35">Last 30 days</span>
                                </div>
                                <Panel className="p-5 h-56">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={data.daily.map((d) => ({ ...d, label: d.day.slice(5) }))} margin={{ top: 10, right: 5, left: -25, bottom: 0 }}>
                                            <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                                            <XAxis dataKey="label" stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} interval={4} />
                                            <YAxis allowDecimals={false} stroke="rgba(255,255,255,0.35)" fontSize={11} tickLine={false} axisLine={false} />
                                            <Tooltip {...tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.03)" }}
                                                formatter={(v, name, p) => name === "quizzes"
                                                    ? [`${v} quizzes${p.payload.avg_percent != null ? `, avg ${Math.round(p.payload.avg_percent)}%` : ""}`, ""]
                                                    : [v, name]} />
                                            <Bar dataKey="quizzes" fill="#efa943" radius={[4, 4, 0, 0]} barSize={10} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </Panel>
                            </div>

                            <div>
                                <Eyebrow>Hardest topics (lowest average mastery)</Eyebrow>
                                <Panel className="divide-y divide-white/6">
                                    {data.weakest_topics.length === 0 ? (
                                        <p className="p-4 text-[13px] text-white/45">No quiz data yet.</p>
                                    ) : data.weakest_topics.map((t) => (
                                        <div key={t.folder_name + t.topic} className="px-4 py-3">
                                            <div className="flex items-center justify-between mb-1.5 gap-3">
                                                <p className="text-[13px] text-white/85 truncate">
                                                    {t.topic} <span className="text-white/35">· {t.folder_name}</span>
                                                </p>
                                                <span className="text-[11.5px] shrink-0" style={{ color: masteryColor(t.avg_mastery) }}>
                                                    {Math.round(t.avg_mastery * 100)}% · {t.students} student{t.students === 1 ? "" : "s"}
                                                </span>
                                            </div>
                                            <MasteryBar value={t.avg_mastery} />
                                        </div>
                                    ))}
                                </Panel>
                            </div>
                        </div>

                        <div className="space-y-8">
                            <div>
                                <Eyebrow>Needs attention</Eyebrow>
                                <Panel className="divide-y divide-white/6">
                                    {data.at_risk.length === 0 ? (
                                        <p className="p-4 text-[13px] text-white/45">No students at risk right now.</p>
                                    ) : data.at_risk.map((s) => (
                                        <Link key={s.id} to={`/admin/students/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/3 transition">
                                            <AlertTriangle className="w-3.5 h-3.5 text-brand-accent shrink-0" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-[13px] text-white/85 truncate">{s.full_name || s.email}</p>
                                                <p className="text-[11px] text-white/40">{s.weak_topics} weak topics · last quiz {s.last_percent != null ? `${Math.round(s.last_percent)}%` : "—"}</p>
                                            </div>
                                            <span className={`text-[13px] font-bold ${scoreColor(s.avg_percent)}`}>{Math.round(s.avg_percent ?? 0)}%</span>
                                            <ChevronRight className="w-3.5 h-3.5 text-white/25" />
                                        </Link>
                                    ))}
                                </Panel>
                            </div>
                            <div>
                                <Eyebrow>Topic mastery distribution</Eyebrow>
                                <Panel className="p-4 h-44">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={["Needs work", "Developing", "Mastered"].map((l) => ({ label: l, topics: data.mastery_distribution.find((d) => d.label === l)?.topics || 0 }))} layout="vertical" margin={{ left: -10 }}>
                                            <XAxis type="number" hide allowDecimals={false} />
                                            <YAxis dataKey="label" type="category" stroke="rgba(255,255,255,0.45)" fontSize={11} tickLine={false} axisLine={false} width={84} />
                                            <Tooltip {...tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.03)" }} formatter={(v) => [`${v} student-topics`, ""]} />
                                            <Bar dataKey="topics" radius={[0, 5, 5, 0]} barSize={12}>
                                                {["Needs work", "Developing", "Mastered"].map((l) => <Cell key={l} fill={DIST_COLORS[l]} />)}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </Panel>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </PageShell>
    );
}
