import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Award, Brain, ChevronRight, Target, TrendingUp } from "lucide-react";

import { fetchAdminStudent } from "@/services/learning";
import { MasteryByFolder, ScoreTrend } from "@/pages/dashboard/Analytics";
import {
    PageShell, PageHeader, Panel, Eyebrow, StatRail, Loading, ErrorNote,
} from "@/components/learning/ui";
import { formatDate, scoreColor } from "@/components/learning/format";

export default function AdminStudentDetail() {
    const { id } = useParams();
    const { data, isLoading, isError, error } = useQuery({
        queryKey: ["admin", "student", id],
        queryFn: () => fetchAdminStudent(id),
    });

    if (isLoading) return <PageShell><Loading /></PageShell>;
    if (isError) return <PageShell><ErrorNote error={error} /></PageShell>;

    const { profile, progress, quizzes, folders } = data;
    return (
        <PageShell wide>
            <Link to="/admin/students" className="inline-flex items-center gap-1.5 text-[12.5px] text-white/45 hover:text-white mb-4">
                <ArrowLeft className="w-3.5 h-3.5" /> All students
            </Link>
            <PageHeader eyebrow="Student" title={profile.full_name || profile.email} subtitle={`${profile.email} · joined ${formatDate(profile.created_at)}`} />

            <StatRail
                stats={[
                    { label: "Quizzes completed", value: progress.quizzes_completed, sub: `${progress.questions_answered} answers`, icon: Brain },
                    { label: "Average score", value: progress.avg_percent != null ? `${Math.round(progress.avg_percent)}%` : "—", sub: "all quizzes", icon: Target },
                    { label: "Average mastery", value: progress.avg_mastery != null ? `${Math.round(progress.avg_mastery * 100)}%` : "—", sub: "across topics", icon: TrendingUp },
                    { label: "Topics mastered", value: progress.mastery.filter((m) => m.mastery >= 0.75).length, sub: `of ${progress.mastery.length}`, icon: Award },
                ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-8">
                    {progress.trend.length > 0 && (
                        <div>
                            <Eyebrow>Score trend</Eyebrow>
                            <ScoreTrend trend={progress.trend} />
                        </div>
                    )}
                    <div>
                        <Eyebrow>Mastery by topic</Eyebrow>
                        {progress.mastery.length ? <MasteryByFolder mastery={progress.mastery} /> : (
                            <Panel className="p-4 text-[13px] text-white/45">No quiz answers yet.</Panel>
                        )}
                    </div>
                </div>
                <div className="space-y-8">
                    <div>
                        <Eyebrow>Quiz history</Eyebrow>
                        <Panel className="divide-y divide-white/6 max-h-120 overflow-y-auto">
                            {quizzes.length === 0 ? <p className="p-4 text-[13px] text-white/45">No quizzes yet.</p> : quizzes.map((q) => (
                                <Link key={q.id} to={`/admin/quizzes/${q.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/3 transition">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-[13px] text-white/85 truncate">{q.title}</p>
                                        <p className="text-[11px] text-white/40 truncate">{q.folder_name} · {formatDate(q.created_at)}</p>
                                    </div>
                                    <span className={`text-[13px] font-bold ${scoreColor(q.percent)}`}>
                                        {q.status === "completed" ? `${Math.round(q.percent)}%` : "In progress"}
                                    </span>
                                    <ChevronRight className="w-3.5 h-3.5 text-white/25" />
                                </Link>
                            ))}
                        </Panel>
                    </div>
                    <div>
                        <Eyebrow>Course material</Eyebrow>
                        <Panel className="divide-y divide-white/6">
                            {folders.length === 0 ? <p className="p-4 text-[13px] text-white/45">No folders.</p> : folders.map((f) => (
                                <div key={f.id} className="flex justify-between px-4 py-3 text-[13px]">
                                    <span className="text-white/80 truncate">{f.name}</span>
                                    <span className="text-white/40 shrink-0">{f.indexed}/{f.files} indexed</span>
                                </div>
                            ))}
                        </Panel>
                    </div>
                </div>
            </div>
        </PageShell>
    );
}
