"""Load trusted YAML templates once and substitute runtime data in a single pass."""

from functools import lru_cache
from pathlib import Path
from string import Template

import yaml

from core.ai.note_schemas import SubjectTemplate

PROMPT_DIR = Path(__file__).resolve().parents[2] / "prompts"


@lru_cache(maxsize=1)
def catalog() -> dict[str, dict[str, Template]]:
    groups = {}
    for path in sorted(PROMPT_DIR.glob("*.yml")):
        entries = yaml.safe_load(path.read_text(encoding="utf-8"))
        if not isinstance(entries, dict) or not entries:
            raise ValueError(f"Invalid prompt file: {path.name}")
        templates = {}
        for key, value in entries.items():
            if not isinstance(value, str) or not value.strip() or not Template(value).is_valid():
                raise ValueError(f"Invalid prompt: {path.name}/{key}")
            templates[key] = Template(value)
        groups[path.stem] = templates
    return groups


def render_prompt(group: str, key: str, **fields) -> str:
    return catalog()[group][key].substitute(fields)


def language_key(language: str) -> str:
    mode = (language or "").lower()
    if mode in {"hindi", "hinglish"}:
        return "hinglish"
    return "bilingual" if mode == "bilingual" else "english"


def get_language_instruction(language: str = "english") -> str:
    return render_prompt("languages", language_key(language))


def detect_subject_template(subject_or_text: str) -> SubjectTemplate:
    text = (subject_or_text or "").lower()
    if any(k in text for k in ["low level design", "low-level design", "lld", "class diagram", "object-oriented design"]):
        return "lld"
    if any(k in text for k in ["machine learning", "deep learning", "neural network", "gradient descent", "transformer"]):
        return "machine_learning"
    if any(k in text for k in ["dsa", "algorithm", "data structure", "leetcode", "tree", "graph", "dp", "dynamic programming", "binary search", "linked list", "heap"]):
        return "dsa"
    if any(k in text for k in ["system design", "microservice", "rag", "llm", "transformer", "neural", "machine learning", "deep learning", "distributed", "kubernetes", "kafka", "ai engineering"]):
        return "system_design_ai"
    if any(k in text for k in ["calculus", "algebra", "matrix", "probability", "statistics", "integral", "differential", "geometry", "trigonometry", "math"]):
        return "mathematics"
    if any(k in text for k in ["physics", "chemistry", "biology", "thermodynamics", "circuit", "mechanics", "optics", "organic", "engineering"]):
        return "science_engineering"
    if any(k in text for k in ["python", "javascript", "typescript", "react", "fastapi", "sql", "docker", "git", "programming", "software", "api", "backend", "frontend"]):
        return "programming"
    return "general_theory"


def build_outline_prompt(language: str, subject_hint: str | None = None) -> str:
    hint = render_prompt("outline", "hint", subject=subject_hint) if subject_hint else ""
    return render_prompt("outline", "system", hint_line="\n" + hint if hint else "",
                         language="English" if language == "bilingual" else language)


def is_cheatsheet(style: str) -> bool:
    return style in {"cheatsheet", "cheat_sheet"}


def build_chapter_notes_prompt(
    chapter_title: str,
    start_time: int,
    end_time: int,
    language: str,
    template: SubjectTemplate,
    note_style: str = "detailed",
) -> str:
    subject = template if template in catalog()["subjects"] else "general_theory"
    if is_cheatsheet(note_style):
        return render_prompt(
            "chapter", "quick", chapter_title=chapter_title, start_time=start_time, end_time=end_time,
            grounding=render_prompt("grounding", "rules"), language=get_language_instruction(language),
        )
    return render_prompt(
        "chapter", "system", chapter_title=chapter_title, start_time=start_time, end_time=end_time,
        grounding=render_prompt("grounding", "rules"), visuals=render_prompt("diagrams", "selection"),
        lang_inst=get_language_instruction(language), style_rule=render_prompt("chapter", "detailed"),
        template_inst=render_prompt("subjects", subject), FLOW_RULES=render_prompt("diagrams", "rules"),
    )
