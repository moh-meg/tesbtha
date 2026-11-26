import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Info, Loader2, RefreshCw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { FplSquadData, FplSquadPlayer, PlayerItem } from '../types/match';
import {
  DEFAULT_FPL_EVENT,
  fetchFplSquadData,
  getNextHeadshotCandidateIndex,
  isArabicText,
  resolvePlayerHeadshotCandidates,
} from '../utils/matchesService';

interface FplSquadModalProps {
  player: PlayerItem | null;
  onClose: () => void;
}

const TEAM_KIT_BADGE_CLASSES: Record<string, string> = {
  ARS: 'bg-[#EF0107] text-white ring-white/90',
  AVL: 'bg-[#670E36] text-[#95BFE5] ring-[#95BFE5]/90',
  BHA: 'bg-[#0057B8] text-white ring-white/90',
  BOU: 'bg-[#B50E12] text-white ring-[#111827]',
  BRE: 'bg-[#E30613] text-white ring-white/90',
  BUR: 'bg-[#6C1D45] text-[#99D6EA] ring-[#99D6EA]/90',
  CHE: 'bg-[#034694] text-white ring-white/90',
  CRY: 'bg-[#1B458F] text-white ring-[#C4122E]',
  EVE: 'bg-[#003399] text-white ring-white/90',
  FUL: 'bg-[#111827] text-white ring-[#CC0000]',
  IPS: 'bg-[#3A64A3] text-white ring-white/90',
  LEE: 'bg-[#1D428A] text-[#FFCD00] ring-[#FFCD00]/90',
  LEI: 'bg-[#003090] text-white ring-[#FDBE11]',
  LIV: 'bg-[#C8102E] text-white ring-[#F6EB61]',
  MCI: 'bg-[#6CABDD] text-[#0F172A] ring-[#1C2C5B]',
  MUN: 'bg-[#DA291C] text-white ring-[#FBE122]',
  NEW: 'bg-[#1E293B] text-white ring-white/90',
  NFO: 'bg-[#DD0000] text-white ring-white/90',
  SOU: 'bg-[#D71920] text-white ring-white/90',
  SUN: 'bg-[#EB172B] text-white ring-white/90',
  TOT: 'bg-[#132257] text-white ring-white/90',
  WHU: 'bg-[#7A263A] text-[#1BB1E7] ring-[#1BB1E7]/90',
  WOL: 'bg-[#FDB913] text-[#111827] ring-[#111827]',
};

function getPlayerInitials(webName: string): string {
  const cleaned = webName.replace(/[^a-zA-Z\u0600-\u06FF.\-\s]/g, '').trim();
  if (!cleaned) {
    return 'PL';
  }
  const parts = cleaned.split(/[\s.\-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function PlayerHeadshot({
  photoUrls,
  photoUrl,
  webName,
  fullName,
  teamShortName,
  teamName,
  code,
}: {
  photoUrls?: string[];
  photoUrl: string;
  webName: string;
  fullName?: string;
  teamShortName: string;
  teamName?: string;
  code: number | null;
}) {
  const candidates = resolvePlayerHeadshotCandidates({
    photoUrls,
    photoUrl,
    code,
    fullName,
    webName,
    teamName: teamName || teamShortName,
  });
  const candidateKey = candidates.join('|');
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidateKey]);

  const activeSrc = candidates[candidateIndex] ?? '';
  const isExhausted = !activeSrc;

  if (isExhausted) {
    const kitClass =
      TEAM_KIT_BADGE_CLASSES[teamShortName.toUpperCase()] ??
      'bg-[#1E3A8A] text-white ring-[#FFD60A]';
    const initials = getPlayerInitials(fullName || webName);

    return (
      <div
        aria-hidden="true"
        data-testid="fpl-player-avatar-fallback"
        className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center"
      >
        <div
          className={`relative flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full ring-2 shadow-[0_4px_10px_rgba(0,0,0,0.4)] overflow-hidden ${kitClass}`}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/25 via-transparent to-black/25"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[3px] rounded-full border border-current/25"
          />
          <span className="relative z-10 text-xs sm:text-sm font-black tracking-wide leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]">
            {initials}
          </span>
        </div>
      </div>
    );
  }

  return (
    <img
      key={activeSrc}
      src={activeSrc}
      alt={webName}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={(event) => {
        if (event.currentTarget.getAttribute('src') !== activeSrc) {
          return;
        }
        setCandidateIndex((idx) => getNextHeadshotCandidateIndex(idx, candidates.length));
      }}
      className="h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
    />
  );
}

function PitchPlayerTile({
  player,
  variant = 'pitch',
}: {
  player: FplSquadPlayer;
  variant?: 'pitch' | 'bench';
}) {
  const isBench = variant === 'bench';
  const displayPoints =
    typeof player.points === 'number' && Number.isFinite(player.points) ? player.points : 0;

  return (
    <div
      data-testid={isBench ? 'fpl-bench-player' : 'fpl-pitch-player'}
      className={`relative flex flex-col items-center ${
        isBench ? 'w-full max-w-[104px]' : 'w-[66px] sm:w-[86px]'
      }`}
    >
      {(player.isCaptain || player.isViceCaptain) && (
        <span
          aria-label={player.isCaptain ? 'Captain' : 'Vice Captain'}
          className={`absolute -top-1 right-0.5 z-10 flex h-5 min-w-[20px] items-center justify-center rounded-sm px-1 text-[10px] font-black leading-none shadow-sm ${
            player.isCaptain
              ? 'bg-[#FFD60A] text-[#0F0F12]'
              : 'bg-[#0F172A] text-white ring-1 ring-white/70'
          }`}
        >
          {player.isCaptain ? 'C' : 'VC'}
        </span>
      )}

      <div
        className={`flex items-end justify-center pt-1 ${
          isBench
            ? 'w-full rounded-t-md bg-gradient-to-b from-[#DDE5F4] to-[#CBD5E1] px-1'
            : 'w-full'
        }`}
      >
        <PlayerHeadshot
          photoUrls={player.photoUrls}
          photoUrl={player.photoUrl}
          webName={player.webName}
          fullName={player.fullName}
          teamShortName={player.teamShortName}
          teamName={player.teamName}
          code={player.code}
        />
      </div>

      <div
        className={`w-full rounded-sm px-1 py-1 text-center shadow-sm ${
          isBench ? 'bg-[#0F172A] text-white' : 'bg-[#0F172A]/95 text-white'
        }`}
      >
        <p className="truncate text-[10px] sm:text-[11px] font-bold leading-tight">
          {player.webName}
        </p>
        <p
          dir="ltr"
          data-testid="fpl-player-points"
          className="mt-0.5 truncate text-[10px] font-extrabold tracking-wide text-[#FFD60A] tabular-nums"
        >
          {displayPoints} pts
        </p>
      </div>
    </div>
  );
}

export function FplSquadModal({ player, onClose }: FplSquadModalProps) {
  const [squad, setSquad] = useState<FplSquadData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadSquad = useCallback(async (entryId: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setPreviewNotice(null);
    setSquad(null);

    const result = await fetchFplSquadData(entryId, DEFAULT_FPL_EVENT);
    return result;
  }, []);

  useEffect(() => {
    if (!player) {
      setSquad(null);
      setIsLoading(false);
      setErrorMessage(null);
      setPreviewNotice(null);
      return;
    }

    let active = true;

    void loadSquad(player.playerId).then((result) => {
      if (!active) {
        return;
      }
      if (result.squad) {
        setSquad(result.squad);
        setPreviewNotice(result.previewNotice ?? null);
        setErrorMessage(null);
      } else {
        setSquad(null);
        setPreviewNotice(null);
        setErrorMessage(
          result.errorMessage ??
            'لا توجد تشكيلة متاحة لهذا اللاعب في الجولة 11.',
        );
      }
      setIsLoading(false);
    });

    return () => {
      active = false;
    };
  }, [player, reloadNonce, loadSquad]);

  useEffect(() => {
    if (!player) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [player, onClose]);

  const gkRow = squad?.startingXI.filter((p) => p.elementType === 1) ?? [];
  const defRow = squad?.startingXI.filter((p) => p.elementType === 2) ?? [];
  const midRow = squad?.startingXI.filter((p) => p.elementType === 3) ?? [];
  const fwdRow = squad?.startingXI.filter((p) => p.elementType === 4) ?? [];
  const formationRows = [gkRow, defRow, midRow, fwdRow].filter((row) => row.length > 0);

  return (
    <AnimatePresence>
      {player && (
        <motion.div
          key="fpl-squad-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#00124A]/75 p-0 sm:p-4 backdrop-blur-sm"
        >
          <motion.div
            key={player.id}
            role="dialog"
            aria-modal="true"
            aria-labelledby="fpl-squad-modal-title"
            data-testid="fpl-squad-modal"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-[740px] flex-col overflow-hidden rounded-t-2xl sm:rounded-lg bg-[#EFEFEF] shadow-[0_24px_64px_rgba(0,12,54,0.65)] border-t-4 border-[#FF3B30]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 bg-[#0038C7] px-4 py-3 sm:px-5 text-white">
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق التشكيلة"
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#FFD60A]"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="min-w-0 flex-1 text-right">
                <h2
                  id="fpl-squad-modal-title"
                  dir={isArabicText(player.playerName) ? 'rtl' : 'ltr'}
                  className="truncate text-base sm:text-lg font-extrabold text-white"
                >
                  {player.playerName}
                </h2>
                <p
                  dir="ltr"
                  className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-xs font-semibold text-white/85 tabular-nums"
                >
                  <span>ID : {player.playerId}</span>
                  <span aria-hidden="true">·</span>
                  <span>GW 11</span>
                  {squad?.eventPoints !== null && squad?.eventPoints !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#FFD60A]">
                        {squad.eventPoints} pts
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto">
              {isLoading ? (
                <div
                  data-testid="fpl-squad-loading"
                  className="flex min-h-[260px] flex-col items-center justify-center gap-3 px-6 py-10 text-center"
                >
                  <Loader2
                    className="h-8 w-8 animate-spin text-[#0038C7]"
                    aria-hidden="true"
                  />
                  <p dir="rtl" className="text-sm font-bold text-[#0F172A]">
                    جاري تحميل تشكيلة FPL للجولة 11...
                  </p>
                </div>
              ) : errorMessage ? (
                <div
                  data-testid="fpl-squad-error"
                  className="flex min-h-[240px] flex-col items-center justify-center gap-4 px-6 py-10 text-center"
                >
                  <AlertCircle className="h-9 w-9 text-[#FF3B30]" aria-hidden="true" />
                  <p dir="rtl" className="max-w-md text-sm sm:text-base font-bold text-[#0F172A]">
                    {errorMessage}
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setReloadNonce((n) => n + 1)}
                      className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md bg-[#0038C7] px-4 py-2 text-xs sm:text-sm font-bold text-white transition-colors hover:bg-[#002DA3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD60A]"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>إعادة المحاولة</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex min-h-[44px] cursor-pointer items-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>
              ) : squad ? (
                <div>
                  {/* Preview Sandbox Notice Banner */}
                  {previewNotice && (
                    <div
                      data-testid="fpl-preview-notice"
                      dir="rtl"
                      className="flex items-start gap-2.5 border-b border-[#F59E0B]/40 bg-[#FEF3C7] px-4 py-2.5 text-xs font-semibold leading-relaxed text-[#78350F]"
                    >
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                      <p>{previewNotice}</p>
                    </div>
                  )}

                  {/* Football Pitch for Starting XI (1-11) */}
                  <div
                    data-testid="fpl-pitch"
                    className="relative overflow-hidden bg-gradient-to-b from-[#0E7A46] via-[#0B663A] to-[#08532F] px-2 py-4 sm:px-5 sm:py-5"
                  >
                    {/* Subtle Pitch Markings */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-3 rounded border border-white/20"
                    >
                      <div className="absolute top-1/2 left-0 right-0 h-px -translate-y-1/2 bg-white/20" />
                      <div className="absolute top-1/2 left-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
                      <div className="absolute top-0 left-1/2 h-14 w-44 -translate-x-1/2 border-x border-b border-white/20" />
                      <div className="absolute bottom-0 left-1/2 h-14 w-44 -translate-x-1/2 border-x border-t border-white/20" />
                    </div>

                    <div className="relative z-10 flex flex-col gap-3 sm:gap-4">
                      {formationRows.map((row, rowIdx) => (
                        <div
                          key={`row-${rowIdx}`}
                          className="flex flex-wrap items-start justify-center gap-2 sm:gap-4"
                        >
                          {row.map((pitchPlayer) => (
                            <PitchPlayerTile
                              key={`${pitchPlayer.position}-${pitchPlayer.elementId}`}
                              player={pitchPlayer}
                              variant="pitch"
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Substitutes Bench (12-15) */}
                  {squad.bench.length > 0 && (
                    <div
                      data-testid="fpl-bench"
                      className="border-t-2 border-[#0038C7]/25 bg-[#E6EAF2] px-3 py-3.5 sm:px-5 sm:py-4"
                    >
                      <div className="mb-2.5 flex items-center justify-between text-xs font-extrabold text-[#334155]">
                        <span>SUBSTITUTES</span>
                        <span dir="rtl">البدلاء</span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 sm:gap-3 justify-items-center">
                        {squad.bench.map((benchPlayer) => (
                          <PitchPlayerTile
                            key={`${benchPlayer.position}-${benchPlayer.elementId}`}
                            player={benchPlayer}
                            variant="bench"
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
