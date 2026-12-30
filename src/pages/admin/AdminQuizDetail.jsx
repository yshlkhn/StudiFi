import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";

import { fetchAdminQuiz } from "@/services/learning";
import QuizReview from "@/components/learning/QuizReview";
import AdaptivePlan from "@/components/learning/AdaptivePlan";
import {
    PageShell, PageHeader, Eyebrow, Loading, ErrorNote,
} from "@/components/learning/ui";
import { formatDate, scoreColor } from "@/components/learning/format";

export default function AdminQuizDetail() {
    const { id } = useParams();
    const { data: quiz, isLoading, isError, error } = useQuery({ queryKey: ["admin", "quiz", id], queryFn: () => fetchAdminQuiz(id) });

    if (isLoading) return <PageShell><Loading /></PageShell>;
    if (isError) return <PageShell><ErrorNote error={error} /></PageShell>;

    return (
        <PageShell>
            <Link to={`/admin/students/${quiz.user_id}`} className="inline-flex items-center gap-1.5 text-[12.5px] text-white/45 hover:text-white mb-4">
                <ArrowLeft className="w-3.5 h-3.5" /> {quiz.student_name || quiz.student_email}
            </Link>
            <PageHeader
                eyebrow={`${quiz.folder_name} · ${formatDate(quiz.created_at)}`}
                title={quiz.title}
                action={quiz.status === "completed" ? (
                    <p className={`text-[36px] font-extrabold leading-none ${scoreColor(quiz.percent)}`}>{Math.round(quiz.percent)}%</p>
                ) : <span className="text-[13px] text-white/45">In progress</span>}
            />
            <div className="mb-8">
                <Eyebrow>Adaptive plan used</Eyebrow>
                <AdaptivePlan plan={quiz.adaptive_plan} reason={quiz.plan_reason} />
            </div>
            <Eyebrow>Questions and answers</Eyebrow>
            <QuizReview questions={quiz.questions} />
        </PageShell>
    );
}
