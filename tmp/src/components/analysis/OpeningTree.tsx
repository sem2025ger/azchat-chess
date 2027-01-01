import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { RotateCcw, ChevronLeft, ChevronRight, ArrowUpRight } from "lucide-react";
import {
  createPositionSearchApi,
  type PositionSearchResult,
  type PositionGame,
} from "../../services/positions";
import {
  bookMoves,
  openingGame,
  openingMove,
  whiteDrawBlack,
  type OpeningTreeSelection,
} from "../../utils/openingTree";
import type { AnalysisLoad } from "../../utils/analysisWorkspace";
import { analysisCopy } from "./copy";
// FEN keys generated from https://github.com/lichess-org/chess-openings a–e.tsv (CC0 1.0).
import book from "./openingIndex.json";
import "./openingTree.css";
import BroadcastTree from "./BroadcastTree";

const Coach = lazy(() => import("../spieler/CoachChat"));
const names: Record<string, string> = book;
const labels = {
  ru: [
    "Все",
    "Новые",
    "Сильнейшие",
    "Войдите для доступа к базе",
    "База недоступна",
    "Партий с этой позицией нет",
    "Ход",
    "Анализ со Stockfish",
    "Последний известный дебют",
  ],
  en: [
    "All",
    "Newest",
    "Strongest",
    "Sign in to browse games",
    "Database unavailable",
    "No matching games",
    "Move",
    "Analyze with Stockfish",
    "Last known opening",
  ],
  de: [
    "Alle",
    "Neueste",
    "Stärkste",
    "Zum Suchen anmelden",
    "Datenbank nicht verfügbar",
    "Keine passenden Partien",
    "Zug",
    "Mit Stockfish analysieren",
    "Letzte bekannte Eröffnung",
  ],
  az: [
    "Hamısı",
    "Yeni",
    "Ən güclü",
    "Bazaya baxmaq üçün daxil olun",
    "Baza əlçatan deyil",
    "Partiya tapılmadı",
    "Gediş",
    "Stockfish ilə təhlil",
    "Son məlum debüt",
  ],
  tr: [
    "Tümü",
    "En yeni",
    "En güçlü",
    "Aramak için giriş yapın",
    "Veritabanı kullanılamıyor",
    "Parti bulunamadı",
    "Hamle",
    "Stockfish ile analiz",
    "Son bilinen açılış",
  ],
  ua: [
    "Усі",
    "Нові",
    "Найсильніші",
    "Увійдіть для пошуку",
    "База недоступна",
    "Партій не знайдено",
    "Хід",
    "Аналіз зі Stockfish",
    "Останній відомий дебют",
  ],
};
const navigationLabels = {
  ru: { first: "К началу", back: "Назад", forward: "Вперёд" },
  en: { first: "First position", back: "Previous move", forward: "Next move" },
  de: { first: "Zum Anfang", back: "Vorheriger Zug", forward: "Nächster Zug" },
  az: { first: "Başlanğıca", back: "Geri", forward: "İrəli" },
  tr: { first: "Başa dön", back: "Geri", forward: "İleri" },
  ua: { first: "До початку", back: "Назад", forward: "Вперед" },
};

type Props = {
  fen: string;
  history: string[];
  ply: number;
  language: keyof typeof labels;
  token: string;
  accountId?: string;
  onFirst: () => void;
  onBack: () => void;
  onForward: () => void;
  onAnalyze: () => void;
  onMove: (from: string, to: string, promotion?: string) => unknown;
  initialSelection?: OpeningTreeSelection;
  onGame: (analysis: AnalysisLoad, game: PositionGame, selection: OpeningTreeSelection) => void;
};
export default function OpeningTree(props: Props) {
  const { fen, history, ply, language, token, accountId } = props;
  const words = analysisCopy[language],
    l = labels[language];
  const nav = navigationLabels[language];
  const [source, setSource] = useState<"broadcast" | "archive">(props.initialSelection?.source ?? "broadcast");
  const [scope, setScope] = useState<"all" | "nrw">(props.initialSelection?.scope ?? "all");
  const [sort, setSort] = useState<"newest" | "strongest">(props.initialSelection?.archiveSort ?? "newest");
  const [broadcastRating, setBroadcastRating] = useState(props.initialSelection?.broadcastRating ?? 2400);
  const [broadcastSort, setBroadcastSort] = useState<"newest" | "strongest">(props.initialSelection?.broadcastSort ?? "newest");
  const selected: OpeningTreeSelection = { source, scope, archiveSort: sort, broadcastRating, broadcastSort };
  const moves = useMemo(() => bookMoves(fen, names), [fen]);
  return (
    <div className="az-opening">
      <div className="az-filter az-history-row">
        <button type="button" className="az-history-button az-first" onClick={props.onFirst} disabled={ply <= 0}
          aria-label={nav.first} title={nav.first}><RotateCcw size={22} aria-hidden="true" /></button>
        <button type="button" className="az-history-button az-back" onClick={props.onBack} disabled={ply <= 0}
          aria-label={nav.back} title={nav.back}><ChevronLeft size={27} aria-hidden="true" /></button>
        <button type="button" className="az-history-button az-forward" onClick={props.onForward} disabled={ply >= history.length - 1}
          aria-label={nav.forward} title={nav.forward}><ChevronRight size={27} aria-hidden="true" /></button>
        <button type="button" className="az-engine" onClick={props.onAnalyze}>
          <span className="az-engine-label">{l[7]}</span><ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>
      {token && import.meta.env.VITE_POSITION_SEARCH_ENABLED === "true" && (
        <div className="az-filter az-source-tabs">
          <button type="button" aria-pressed={source === "broadcast"} onClick={() => setSource("broadcast")}>Lichess Broadcast</button>
          <button type="button" aria-pressed={source === "archive"} onClick={() => setSource("archive")}>ChessAZ</button>
        </div>
      )}
      {source === "broadcast" && <BroadcastTree fen={fen} language={language} onMove={props.onMove}
        onGame={(analysis, game) => props.onGame(analysis, game, selected)} reference={moves}
        rating={broadcastRating} sort={broadcastSort} onRatingChange={setBroadcastRating} onSortChange={setBroadcastSort} />}
      {token && import.meta.env.VITE_AI_COACH_ENABLED === "true" && (
        <Suspense fallback={words.loading}>
          <Coach
            fen={fen}
            side={fen.split(" ")[1] === "w" ? "white" : "black"}
            token={token}
            accountId={accountId && "analysis:" + accountId}
          />
        </Suspense>
      )}
      {source === "archive" && (!token ? (
        <p role="status">{l[3]}</p>
      ) : import.meta.env.VITE_POSITION_SEARCH_ENABLED !== "true" ? (
        <p role="status">{l[4]}</p>
      ) : (
        <>
          <div className="az-filter">
            <select
              aria-label={words.games}
              value={scope}
              onChange={(e) =>
                setScope(e.target.value === "nrw" ? "nrw" : "all")
              }
            >
              <option value="all">{l[0]}</option>
              <option value="nrw">NRW</option>
            </select>
            <select
              aria-label={words.recent}
              value={sort}
              onChange={(e) =>
                setSort(e.target.value === "newest" ? "newest" : "strongest")
              }
            >
              <option value="newest">{l[1]}</option>
              <option value="strongest">{l[2]}</option>
            </select>
          </div>
          <Results
            key={JSON.stringify([fen, scope, sort, accountId])}
            {...props}
            onGame={(analysis, game) => props.onGame(analysis, game, selected)}
            scope={scope}
            sort={sort}
          />
        </>
      ))}
    </div>
  );
}
function Results({
  fen,
  token,
  language,
  scope,
  sort,
  onGame,
  onMove,
}: Omit<Props, "onGame"> & { onGame: (analysis: AnalysisLoad, game: PositionGame) => void } & Pick<PositionSearchResult, "scope" | "sort">) {
  const [result, setResult] = useState<PositionSearchResult | null | "error">(
    null,
  );
  const [retry, setRetry] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const words = analysisCopy[language],
    l = labels[language];
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const id = setTimeout(async () => {
      try {
        const data = await createPositionSearchApi(
          import.meta.env.VITE_SERVER_URL || "",
        ).search(
          { fen, side: "any", fideId: "", sort, scope, limit: 20 },
          token,
          signal,
        );
        if (!signal.aborted) setResult(data);
      } catch {
        if (!signal.aborted) setResult("error");
      }
    }, 240);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [fen, scope, sort, token, retry]);
  if (result === null) return <p role="status">{words.loading}</p>;
  if (result === "error")
    return (
      <p role="alert">
        {words.loadError}{" "}
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setRetry((n) => n + 1);
          }}
        >
          {words.retry}
        </button>
      </p>
    );
  if (!result.total) return <p role="status">{l[5]}</p>;
  return (
    <>
      <div className="az-row">
        <span>{l[6]}</span>
        <span>{words.games}</span>
        <small>
          {words.white} / {words.draw} / {words.black}
        </small>
      </div>
      {invalid && <p role="alert">{words.gameError}</p>}
      {result.nextMoves.map((row) => {
        const values = whiteDrawBlack(row, result.perspective);
        return (
          <button
            type="button"
            key={row.move}
            className="az-row"
            onClick={() => {
              try {
                if (onMove(...openingMove(fen, row.move)) === false)
                  setInvalid(true);
              } catch {
                setInvalid(true);
              }
            }}
          >
            <strong>{row.move}</strong>
            <span>{row.count.toLocaleString()}</span>
            <span>
              {values.some(Boolean) ? (
                <>
                  {values.join("% · ")}%
                  <span className="az-strip" aria-hidden="true">
                    {values.map((v, i) => (
                      <i key={i} style={{ flex: v }} />
                    ))}
                  </span>
                </>
              ) : (
                "—"
              )}
            </span>
          </button>
        );
      })}
      <h3>
        {words.games} · {result.total.toLocaleString()}
      </h3>
      {result.games.map((g) => (
        <button
          type="button"
          key={g.id}
          className="az-game"
          onClick={() => {
            try {
              onGame(openingGame(fen, g), g);
            } catch {
              setInvalid(true);
            }
          }}
        >
          <span>
            {g.white} {g.whiteRating || ""} – {g.black} {g.blackRating || ""}
          </span>
          <strong>{g.result}</strong>
          <small>
            {[g.date, g.event, g.source].filter(Boolean).join(" · ")}
          </small>
        </button>
      ))}
    </>
  );
}
