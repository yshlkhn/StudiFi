import { Sparkles } from "lucide-react";
import { DifficultyBadge, MasteryBar } from "./ui";
import { masteryLabel } from "./format";

/** Shows what the adaptive engine decided for a quiz and why. */
export default function AdaptivePlan({ plan, reason, compact = false }) {
    if (!plan?.length) return null;
    return (
        <div>
            {reason && (
                <p className="flex items-start gap-2 text-[13px] text-white/65 leading-relaxed mb-3">
                    <Sparkles className="w-4 h-4 text-brand-secondary shrink-0 mt-0.5" />
                    {reason}
                </p>
            )}
            <div className="divide-y divide-white/6 rounded-lg border border-white/[0.07]">
                {plan.map((p) => (
                    <div key={p.topic} className="px-3.5 py-3">
                        <div className="flex items-center justify-between gap-3 mb-1.5">
                            <p className="text-[13px] font-medium text-white/90 truncate">{p.topic}</p>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11.5px] text-white/40">{p.count} Q</span>
                                <DifficultyBadge level={p.difficulty} />
                            </div>
                        </div>
                        {!compact && (
                            <>
                                <MasteryBar value={p.reason?.startsWith("New topic") ? 0 : p.mastery} />
                                <div className="flex justify-between mt-1">
                                    <span className="text-[11px] text-white/40">{p.reason}</span>
                                    <span className="text-[11px] text-white/35">
                                        {p.reason?.startsWith("New topic")
                                            ? "Not tested yet"
                                            : `${Math.round(p.mastery * 100)}% · ${masteryLabel(p.mastery)}`}
                                    </span>
                                </div>
                            </>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
