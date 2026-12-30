import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Brain, Target, TrendingUp, Award, ChevronRight, BarChart3 } from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";

import { fetchProgress } from "@/services/learning";
import {
    PageShell, PageHeader, Panel, Eyebrow, StatRail, Loading, ErrorNote, EmptyState, MasteryBar,
} from "@/components/learning/ui";
import { masteryColor, masteryLabel, tooltipStyle, primaryBtn } from "@/components/learning/format";

/** Mastery per topic, grouped by course folder. Shared with the admin student page. */
export function MasteryByFolder({ mastery }) {
    const byFolder = mastery.reduce((acc, row) => {
        (acc[row.folder_name] ||= []).push(row);
        return acc;
    }, {});
    return (
        <div className="space-y-6">
            {Object.entries(byFolder).map(([folder, rows]) => (
                <div key={folder}>
                    <p className="text-[12.5px] font-semibold text-white/70 mb-2">{folder}</p>
                    <Panel className="divide-y divide-white/6">
                        {rows.map((r) => (
                            <div key={r.topic} className="px-4 py-3">
                                <div className="flex items-center justify-between gap-3 mb-1.5">
                                    <p className="text-[13px] text-white/85 truncate">{r.topic}</p>
                                    <span className="text-[11.5px] shrink-0" style={{ color: masteryColor(r.mastery) }}>
                                        {Math.round(r.mastery * 100)}% · {masteryLabel(r.mastery)}
                                    </span>
                                </div>
                                <MasteryBar value={r.mastery} />
                                <p className="text-[11px] text-white/35 mt-1">
                                    {r.correct}/{r.attempts} correct{r.accuracy != null && ` (${r.accuracy}%)`}
                                    {r.streak >= 2 && ` · ${r.streak} in a row`}
                                    {r.streak <= -2 && ` · missed last ${-r.streak}`}
                                </p>
                            </div>
                        ))}
                    </Panel>
                </div>
            ))}
        </div>
    );
}

export function ScoreTrend({ trend }) {
    const data = trend.map((t, i) => ({ n: `#${i + 1}`, score: Math.round(t.percent), title: t.title }));
    return (
        <Panel className="p-5 h-56">
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#efa943" stopOpacity={0.35} />
                            <stop offset="100%" stopColor="#efa943" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis dataKey="n" stroke="rgba(255,255,255,0.35)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} stroke="rgba(255,255,255,0.35)" fontSize={11} tickLine={false} axisLine={false} width={28} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [`${v}%`, "Score"]} labelFormatter={(l, p) => p?.[0]?.payload?.title || l} />
                    <Area type="monotone" dataKey="score" stroke="#efa943" strokeWidth={2} fill="url(#trendFill)" />
                </AreaChart>
            </ResponsiveContainer>
        </Panel>
    );
}

export default function Analytics() {
    const { data, isLoading, isError, error } = useQuery({ queryKey: ["progress"], queryFn: fetchProgress });

    return (
        <PageShell wide>
            <PageHeader
                eyebrow="Analytics"
                title="Your learning progress"
                subtitle="Mastery is estimated from every answer you give, weighted by question difficulty. It drives what your next quiz focuses on."
            />
            {isLoading ? (
                <Loading />
            ) : isError ? (
                <ErrorNote error={error} />
            ) : data.quizzes_completed === 0 ? (
                <Panel>
                    <EmptyState
                        icon={BarChart3}
                        title="No quiz results yet"
                        text="Take your first adaptive quiz and your topic mastery will show up here."
                        action={<Link to="/quizes" className={primaryBtn}>Take a quiz</Link>}
                    />
                </Panel>
            ) : (
                <>
                    <StatRail
                        stats={[
                            { label: "Quizzes completed", value: data.quizzes_completed, sub: `${data.questions_answered} answers`, icon: Brain },
                            { label: "Average score", value: `${Math.round(data.avg_percent ?? 0)}%`, sub: "all quizzes", icon: Target },
                            { label: "Average mastery", value: `${Math.round((data.avg_mastery ?? 0) * 100)}%`, sub: "across topics", icon: TrendingUp },
                            {
                                label: "Topics mastered",
                                value: data.mastery.filter((m) => m.mastery >= 0.75).length,
                                sub: `of ${data.mastery.length}`,
                                icon: Award,
                            },
                        ]}
                    />
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                        <div className="lg:col-span-2 space-y-8">
                            <div>
                                <Eyebrow>Score trend</Eyebrow>
                                <ScoreTrend trend={data.trend} />
                            </div>
                            <div>
                                <Eyebrow>Mastery by topic</Eyebrow>
                                <MasteryByFolder mastery={data.mastery} />
                            </div>
                        </div>
                        <div>
                            <Eyebrow>Recommended next</Eyebrow>
                            <Panel className="divide-y divide-white/6">
                                {data.recommendations.length === 0 ? (
                                    <p className="p-4 text-[13px] text-white/50">Everything is mastered. Keep up the spaced review!</p>
                                ) : (
                                    data.recommendations.map((r) => (
                                        <Link
                                            key={r.folder_id + r.topic}
                                            to="/quizes"
                                            className="flex items-center gap-3 px-4 py-3.5 hover:bg-white/3 transition group"
                                        >
                                            <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: masteryColor(r.mastery) }} />
                                            <p className="flex-1 text-[12.5px] text-white/70 leading-snug">{r.message}</p>
                                            <ChevronRight className="w-3.5 h-3.5 text-white/25" />
                                        </Link>
                                    ))
                                )}
                            </Panel>
                        </div>
                    </div>
                </>
            )}
        </PageShell>
    );
}
