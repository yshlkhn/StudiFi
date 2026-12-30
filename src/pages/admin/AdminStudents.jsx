import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Search, Users } from "lucide-react";

import { fetchAdminStudents } from "@/services/learning";
import AdminNav from "./AdminNav";
import {
    PageShell, PageHeader, Panel, Loading, ErrorNote, EmptyState, MasteryBar,
} from "@/components/learning/ui";
import { formatDate, scoreColor } from "@/components/learning/format";

export default function AdminStudents() {
    const navigate = useNavigate();
    const [search, setSearch] = useState("");
    const { data = [], isLoading, isError, error } = useQuery({
        queryKey: ["admin", "students", search],
        queryFn: () => fetchAdminStudents(search),
        placeholderData: (prev) => prev,
    });

    return (
        <PageShell wide>
            <PageHeader eyebrow="Admin" title="Students" subtitle="Scores and topic mastery for every student. Open a student to see their full progress." />
            <AdminNav />
            <div className="flex items-center gap-2 bg-[#0f1e35] border border-white/10 focus-within:border-brand-secondary/40 rounded-lg px-3 py-2.5 mb-4 max-w-sm">
                <Search className="w-4 h-4 text-white/35" />
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name or email"
                    className="bg-transparent outline-none text-[13px] text-white placeholder:text-white/25 w-full"
                    aria-label="Search students"
                />
            </div>
            {isLoading ? <Loading /> : isError ? <ErrorNote error={error} /> : data.length === 0 ? (
                <Panel><EmptyState icon={Users} title="No students found" /></Panel>
            ) : (
                <Panel className="overflow-x-auto">
                    <table className="w-full text-left min-w-180">
                        <thead>
                            <tr className="text-[11px] uppercase tracking-wider text-white/35 border-b border-white/[0.07]">
                                <th className="px-4 py-3 font-medium">Student</th>
                                <th className="px-4 py-3 font-medium">Quizzes</th>
                                <th className="px-4 py-3 font-medium">Avg score</th>
                                <th className="px-4 py-3 font-medium">Last score</th>
                                <th className="px-4 py-3 font-medium w-44">Avg mastery</th>
                                <th className="px-4 py-3 font-medium">Weak topics</th>
                                <th className="px-4 py-3 font-medium">Last quiz</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/6">
                            {data.map((s) => (
                                <tr key={s.id} onClick={() => navigate(`/admin/students/${s.id}`)} className="hover:bg-white/3 cursor-pointer transition">
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-2">
                                            {s.at_risk && <AlertTriangle className="w-3.5 h-3.5 text-brand-accent shrink-0" aria-label="At risk" />}
                                            <div className="min-w-0">
                                                <p className="text-[13px] text-white/90 truncate">{s.full_name || "—"}</p>
                                                <p className="text-[11.5px] text-white/40 truncate">{s.email}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3 text-[13px] text-white/70">{s.quizzes_completed}</td>
                                    <td className={`px-4 py-3 text-[13px] font-semibold ${scoreColor(s.avg_percent)}`}>{s.avg_percent != null ? `${Math.round(s.avg_percent)}%` : "—"}</td>
                                    <td className={`px-4 py-3 text-[13px] ${scoreColor(s.last_percent)}`}>{s.last_percent != null ? `${Math.round(s.last_percent)}%` : "—"}</td>
                                    <td className="px-4 py-3">
                                        {s.avg_mastery != null ? (
                                            <div className="flex items-center gap-2">
                                                <div className="flex-1"><MasteryBar value={s.avg_mastery} /></div>
                                                <span className="text-[11.5px] text-white/50 w-9 text-right">{Math.round(s.avg_mastery * 100)}%</span>
                                            </div>
                                        ) : <span className="text-[12px] text-white/30">Not tested</span>}
                                    </td>
                                    <td className="px-4 py-3 text-[13px] text-white/70">{s.weak_topics}</td>
                                    <td className="px-4 py-3 text-[12px] text-white/45">{formatDate(s.last_quiz_at)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Panel>
            )}
        </PageShell>
    );
}
