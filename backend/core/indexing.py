import math
import re
import hashlib
from typing import Optional
import chromadb
from chromadb import EmbeddingFunction, Documents, Embeddings


class LightweightEmbeddingFunction(EmbeddingFunction):
    """Zero-dependency, low-memory word + trigram hash embedding for ChromaDB.

    Avoids loading heavy ONNX/PyTorch models (~400MB+ RAM) so ChromaDB runs
    reliably inside 512MB cloud containers (e.g., Render Free Tier).
    """

    DIM = 256

    def __call__(self, input: Documents) -> Embeddings:
        embeddings: Embeddings = []
        for text in input:
            vec = [0.0] * self.DIM
            tokens = re.findall(r"[a-z0-9]+", (text or "").lower())
            features = list(tokens)
            for tok in tokens:
                if len(tok) >= 3:
                    features.extend(tok[i : i + 3] for i in range(len(tok) - 2))

            for feat in features:
                digest = hashlib.md5(feat.encode("utf-8")).digest()
                idx = int.from_bytes(digest[:2], "big") % self.DIM
                sign = 1.0 if (digest[2] & 1) == 0 else -1.0
                vec[idx] += sign

            norm = math.sqrt(sum(v * v for v in vec)) or 1.0
            embeddings.append([v / norm for v in vec])
        return embeddings


class FrameIndexer:
    """Frame-by-frame vector & metadata index backed by ChromaDB."""

    def __init__(
        self,
        persist_path: str = "./chroma_db",
        collection_name: str = "drone_frames_v2",
        in_memory: bool = False,
    ):
        self.client = chromadb.EphemeralClient() if in_memory else chromadb.PersistentClient(path=persist_path)
        self.embedding_fn = LightweightEmbeddingFunction()
        self.collection = self.client.get_or_create_collection(
            name=collection_name,
            embedding_function=self.embedding_fn,
        )

    def index_frame(self, frame_id: str, description: str, metadata: dict):
        """Stores or updates a frame description and its telemetry metadata."""
        clean_meta = {
            k: (v if isinstance(v, (str, int, float, bool)) else str(v))
            for k, v in metadata.items()
        }
        self.collection.upsert(
            ids=[str(frame_id)],
            documents=[description],
            metadatas=[clean_meta],
        )

    def search_frames(self, query: str, n_results: int = 5) -> list[dict]:
        """Finds frames based on a natural language query (e.g., 'blue truck')."""
        count = self.collection.count()
        if count == 0:
            return []

        raw = self.collection.query(
            query_texts=[query],
            n_results=min(n_results, count),
        )
        ids = raw.get("ids", [[]])[0]
        docs = raw.get("documents", [[]])[0]
        metas = raw.get("metadatas", [[]])[0]
        dists = raw.get("distances", [[]])[0]

        results = []
        for idx, fid in enumerate(ids):
            dist = dists[idx] if idx < len(dists) else None
            results.append(
                {
                    "frame_id": fid,
                    "description": docs[idx] if idx < len(docs) else "",
                    "metadata": metas[idx] if idx < len(metas) else {},
                    "relevance": round(max(0.0, 1.0 - dist), 3) if dist is not None else None,
                }
            )
        return results

    def list_frames(self, limit: int = 50, alert_only: bool = False, zone: Optional[str] = None) -> list[dict]:
        """Returns indexed frames in reverse chronological order."""
        where_filter = {}
        if alert_only and zone:
            where_filter = {"$and": [{"is_alert": True}, {"zone": zone}]}
        elif alert_only:
            where_filter = {"is_alert": True}
        elif zone:
            where_filter = {"zone": zone}

        raw = self.collection.get(
            where=where_filter if where_filter else None,
            include=["documents", "metadatas"],
        )
        ids = raw.get("ids", [])
        docs = raw.get("documents", [])
        metas = raw.get("metadatas", [])

        items = []
        for idx, fid in enumerate(ids):
            items.append(
                {
                    "frame_id": fid,
                    "description": docs[idx] if idx < len(docs) else "",
                    "metadata": metas[idx] if idx < len(metas) else {},
                }
            )

        items.sort(key=lambda x: x["metadata"].get("timestamp", ""), reverse=True)
        return items[:limit]
