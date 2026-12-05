"""Summarizer and concise title generator using server-managed providers."""

from __future__ import annotations

from typing import Optional

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnablePassthrough
from langchain_text_splitters import RecursiveCharacterTextSplitter

from core.provider_router import get_text_llm
from core.rate_limiter import retry_with_backoff


def split_transcript(transcript: str) -> list[str]:
    splitter = RecursiveCharacterTextSplitter(chunk_size=3000, chunk_overlap=200)
    return splitter.split_text(transcript)


def summarize(transcript: str, groq_api_key: Optional[str] = None) -> str:
    _ = groq_api_key
    llm = get_text_llm(temperature=0.2, max_tokens=1500)
    map_prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "Summarize this portion of a video transcript concisely."),
            ("human", "{text}"),
        ]
    )
    map_chain = map_prompt | llm | StrOutputParser()
    chunks = split_transcript(transcript)
    chunk_summaries = [retry_with_backoff(lambda c=chunk: map_chain.invoke({"text": c}), provider="groq") for chunk in chunks]
    combined = "\n\n".join(chunk_summaries)

    combined_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "Combine these partial summaries into one comprehensive, structured video summary in bullet points.",
            ),
            ("human", "{text}"),
        ]
    )
    combined_chain = (
        RunnablePassthrough() | RunnableLambda(lambda x: {"text": x}) | combined_prompt | llm | StrOutputParser()
    )
    return combined_chain.invoke(combined)


def generate_title(transcript: str, groq_api_key: Optional[str] = None) -> str:
    _ = groq_api_key
    llm = get_text_llm(temperature=0.2, light=True, max_tokens=40)
    title_chain = (
        RunnablePassthrough()
        | RunnableLambda(lambda x: {"text": x})
        | ChatPromptTemplate.from_messages(
            [
                (
                    "system",
                    "Based on the transcript, generate a short professional educational video title "
                    "(max 7 words). Only return the title, nothing else.",
                ),
                ("human", "{text}"),
            ]
        )
        | llm
        | StrOutputParser()
    )
    raw_title = retry_with_backoff(lambda: title_chain.invoke(transcript[:2000]), provider="groq").strip()
    clean_title = raw_title.splitlines()[0].strip().strip('"\'#*-: ')
    if not clean_title:
        raise ValueError("Generated title was empty.")
    return clean_title[:80]
