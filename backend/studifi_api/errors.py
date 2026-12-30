class ApiError(Exception):
    """An error with an HTTP status that is safe to show to the client."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status
