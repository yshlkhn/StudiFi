import { Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

export default function AdminRoute({ children }) {
    const { loading, profileLoading, isAdmin } = useAuth();

    if (loading || profileLoading) {
        return (
            <div className="min-h-full flex items-center justify-center py-24">
                <div className="text-white/50 text-sm">Checking access…</div>
            </div>
        );
    }

    return isAdmin ? children : <Navigate to="/dashboard" replace />;
}
