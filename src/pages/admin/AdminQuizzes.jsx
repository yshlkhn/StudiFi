import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Brain } from "lucide-react";

import { fetchAdminQuizzes } from "@/services/learning";
import AdminNav from "./AdminNav";
import {
    PageShell, PageHeader, Panel, Loading, ErrorNote, EmptyState,
} from "@/components/learning/ui";
import { formatDate, scoreColor } from "@/components/learning/format";

export default function AdminQuizzes() {
    const navigate = useNavigate();
    const { data = [], isLoading, isError, error } = useQuery({ queryKey: ["admin", "quizzes"], queryFn: fetchAdminQuizzes });

    return (
        <PageShell wide>
            <PageHeader eyebrow="Admin" title="Quizzes" subtitle="Every adaptive quiz generated for students, newest first." />
            <AdminNav />
            {isLoading ? <Loading /> : isError ? <ErrorNote error={error} /> : data.length === 0 ? (
                <Panel><EmptyState icon={Brain} title="No quizzes yet" /></Panel>
            ) : (
                <Panel className="overflow-x-auto">
                    <table className="w-full text-left min-w-180">
                        <thead>
                            <tr className="text-[11px] uppercase tracking-wider text-white/35 border-b border-white/[0.07]">
                                <th className="px-4 py-3 font-medium">Quiz</th>
                                <th className="px-4 py-3 font-medium">Student</th>
                                <th className="px-4 py-3 font-medium">Difficulty</th>
                                <th className="px-4 py-3 font-medium">Source</th>
                                <th className="px-4 py-3 font-medium">Score</th>
                                <th className="px-4 py-3 font-medium">Created</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/6">
                            {data.map((q) => (
                                <tr key={q.id} onClick={() => navigate(`/admin/quizzes/${q.id}`)} className="hover:bg-white/3 cursor-pointer transition">
                                    <td className="px-4 py-3">
                                        <p className="text-[13px] text-white/90 truncate max-w-64">{q.title}</p>
                                        <p className="text-[11.5px] text-white/40">{q.folder_name} · {q.num_questions} questions</p>
                                    </td>
                                    <td className="px-4 py-3 text-[12.5px] text-white/70">{q.student_name || q.student_email}</td>
                                    <td className="px-4 py-3 text-[12px] text-white/55">{q.difficulties}</td>
                                    <td className="px-4 py-3 text-[12px] text-white/55">{q.source === "tutor_chat" ? "Tutor chat" : q.source === "file_viewer" ? "File viewer" : "Quiz page"}</td>
                                    <td className={`px-4 py-3 text-[13px] font-semibold ${scoreColor(q.percent)}`}>
                                        {q.status === "completed" ? `${q.score}/${q.num_questions} (${Math.round(q.percent)}%)` : <span className="text-white/40 font-normal">In progress</span>}
                                    </td>
                                    <td className="px-4 py-3 text-[12px] text-white/45">{formatDate(q.created_at)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Panel>
            )}
        </PageShell>
    );
}
