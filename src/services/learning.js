import { api } from "@/lib/api";

// student
export const fetchMe = () => api("/api/me");
export const fetchProgress = () => api("/api/me/progress");
export const fetchQuizzes = () => api("/api/quizzes");
export const fetchQuiz = (id) => api(`/api/quizzes/${id}`);
export const createQuiz = ({ folderId, numQuestions, focusTopic }) =>
    api("/api/quizzes", {
        method: "POST",
        body: { folder_id: folderId, num_questions: numQuestions, focus_topic: focusTopic || "" },
    });
export const submitQuiz = (id, answers) =>
    api(`/api/quizzes/${id}/submit`, { method: "POST", body: { answers } });
export const previewPlan = (folderId, numQuestions) =>
    api(`/api/folders/${folderId}/plan`, { method: "POST", body: { num_questions: numQuestions } });
export const fetchFolderTopics = (folderId) => api(`/api/folders/${folderId}/topics`);
export const tutorChat = ({ folderId, fileId, message, history }) =>
    api("/api/tutor/chat", {
        method: "POST",
        body: { folder_id: folderId, ...(fileId ? { file_id: fileId } : {}), message, history },
    });
export const fetchChatHistory = ({ folderId, fileId }) =>
    api(`/api/tutor/history?${fileId
        ? `file_id=${encodeURIComponent(fileId)}`
        : `folder_id=${encodeURIComponent(folderId)}`}`);

// one opened file (file viewer)
export const fetchFileStudy = (fileId) => api(`/api/files/${fileId}/study`);
export const summarizeFile = (fileId, refresh = false) =>
    api(`/api/files/${fileId}/summary`, { method: "POST", body: { refresh } });
export const createFileQuiz = ({ fileId, numQuestions }) =>
    api("/api/quizzes", { method: "POST", body: { file_id: fileId, num_questions: numQuestions } });

// admin
export const fetchAdminOverview = () => api("/api/admin/overview");
export const fetchAdminStudents = (q) =>
    api(`/api/admin/students${q ? `?q=${encodeURIComponent(q)}` : ""}`);
export const fetchAdminStudent = (id) => api(`/api/admin/students/${id}`);
export const fetchAdminQuizzes = () => api("/api/admin/quizzes");
export const fetchAdminQuiz = (id) => api(`/api/admin/quizzes/${id}`);