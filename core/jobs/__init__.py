"""Persistent background generation jobs and multi-layer lecture caching."""

ACTIVE_JOB_STATUSES = (
    "QUEUED",
    "VALIDATING",
    "ANALYZING_VIDEO",
    "CHECKING_EDUCATIONAL_CONTENT",
    "IDENTIFYING_CHAPTERS",
    "GENERATING_NOTES",
    "VALIDATING_OUTPUT",
    "BUILDING_RAG_INDEX",
)
