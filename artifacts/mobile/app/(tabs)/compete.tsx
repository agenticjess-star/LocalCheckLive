import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Colors, Radius } from "@/constants/colors";
import { getEloTier, getSportColor, getTierColor } from "@/constants/data";
import { Typography } from "@/constants/typography";
import { useApp } from "@/context/AppContext";
import { logGame } from "@/services/gameService";
import { searchProfiles, type ProfileSearchResult } from "@/services/friendService";
import { fetchLeaderboard, type LeaderboardEntry } from "@/services/profileService";

type OpponentOption = {
  id: string;
  displayName: string;
  eloRating: number;
  isFriend: boolean;
};

type Tab = "LEADERBOARD" | "LOG GAME";
type Scope = "GLOBAL" | "LOCAL";

export default function CompeteScreen() {
  const { courts, localCourtId, currentUser, isLocalPlus, visibility } = useApp();
  const { top, bottom } = useSafeAreaInsets();
  const topPad = Platform.OS === "web" ? 67 : top;

  const [tab, setTab] = useState<Tab>("LEADERBOARD");
  const [scope, setScope] = useState<Scope>("LOCAL");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);

  const localCourt = localCourtId ? courts.find((c) => c.id === localCourtId) ?? null : null;

  useEffect(() => {
    let cancelled = false;
    setLeaderboardLoading(true);
    fetchLeaderboard({ localCourtId: scope === "LOCAL" ? localCourtId : null }).then(
      (entries) => {
        if (!cancelled) {
          setLeaderboard(entries);
          setLeaderboardLoading(false);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [scope, localCourtId]);

  const rankedPlayers = [...leaderboard].sort((a, b) => b.eloRating - a.eloRating);
  const myRank = rankedPlayers.findIndex((p) => p.id === currentUser.id) + 1;
  const amIVisible = visibility === "public" && isLocalPlus;
  const showMyRank = myRank > 0 && amIVisible;

  return (
    <View style={styles.container}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: topPad + 12 }]}>
        <View>
          <Text style={styles.headerEyebrow}>LOCALCHECK</Text>
          <Text style={styles.headerTitle}>COMPETE</Text>
          <Text style={styles.headerSub}>
            {scope === "LOCAL" && localCourt
              ? localCourt.name.toUpperCase()
              : scope === "LOCAL"
              ? "LOCAL RANKINGS"
              : "GLOBAL RANKINGS"}
          </Text>
        </View>
        {myRank > 0 && (
          <View style={styles.myRankBadge}>
            <Text style={[styles.myRankNum, !showMyRank && styles.myRankNumDim]}>#{myRank}</Text>
            <Text style={styles.myRankLabel}>
              {showMyRank ? "YOUR RANK" : "HIDDEN — LOCALPLUS"}
            </Text>
          </View>
        )}
      </View>

      {/* ── Tab Row ── */}
      <View style={styles.tabRow}>
        {(["LEADERBOARD", "LOG GAME"] as Tab[]).map((t) => (
          <Pressable
            key={t}
            style={[styles.tabBtn, tab === t && styles.tabBtnActive]}
            onPress={() => setTab(t)}
          >
            <Text style={[styles.tabBtnText, tab === t && styles.tabBtnTextActive]}>
              {t}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === "LEADERBOARD" ? (
        <LeaderboardView
          players={rankedPlayers}
          loading={leaderboardLoading}
          myRank={myRank}
          showMyRank={showMyRank}
          scope={scope}
          setScope={setScope}
          localCourt={localCourt}
          bottom={bottom}
        />
      ) : (
        <LogGameView
          currentUser={currentUser}
          courts={courts}
          bottom={bottom}
          localCourtId={localCourtId}
        />
      )}
    </View>
  );
}

// ─── Leaderboard ──────────────────────────────────────────────────────────────

function LeaderboardView({
  players,
  loading,
  myRank,
  showMyRank,
  scope,
  setScope,
  localCourt,
  bottom,
}: {
  players: LeaderboardEntry[];
  loading: boolean;
  myRank: number;
  showMyRank: boolean;
  scope: Scope;
  setScope: (s: Scope) => void;
  localCourt: ReturnType<typeof useApp>["courts"][number] | null;
  bottom: number;
}) {
  const router = useRouter();
  const { isFriend } = useApp();

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingBottom: Platform.OS === "web" ? 84 : bottom + 100,
      }}
    >
      {/* Scope filter */}
      <View style={styles.filtersRow}>
        <View style={styles.scopeToggle}>
          {(["LOCAL", "GLOBAL"] as Scope[]).map((s) => (
            <Pressable
              key={s}
              style={[styles.scopeBtn, scope === s && styles.scopeBtnActive]}
              onPress={() => setScope(s)}
            >
              <Text style={[styles.scopeBtnText, scope === s && styles.scopeBtnTextActive]}>
                {s}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Scope label */}
      {scope === "LOCAL" && localCourt && (
        <View style={styles.scopeLabel}>
          <View
            style={[
              styles.scopeDot,
              { backgroundColor: getSportColor(localCourt.sport) },
            ]}
          />
          <Text style={styles.scopeLabelText}>{localCourt.name.toUpperCase()}</Text>
        </View>
      )}

      {loading ? (
        <View style={styles.emptyState}>
          <ActivityIndicator color={Colors.accent} />
        </View>
      ) : players.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>NO PLAYERS FOR THIS FILTER</Text>
        </View>
      ) : (
        <>
          {players.map((player, index) => {
            const tier = getEloTier(player.eloRating);
            const tierColor = getTierColor(tier);
            const isTop3 = index < 3;
            const initials = player.displayName
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((p) => p[0])
              .join("")
              .toUpperCase();
            return (
              <Pressable
                key={player.id}
                style={[styles.leaderRow, index === 0 && styles.leaderRowFirst]}
                onPress={() => router.push(`/player/${player.id}`)}
              >
                <Text style={[styles.rank, isTop3 && styles.rankTop]}>
                  {index + 1}
                </Text>
                <PlayerAvatar initials={initials} size={36} accent={index === 0} />
                <View style={styles.playerInfo}>
                  <View style={styles.playerNameRow}>
                    <Text style={styles.playerName} numberOfLines={1}>
                      {player.displayName.toUpperCase()}
                    </Text>
                    {isFriend(player.id) && (
                      <View style={styles.leaderFriendBadge}>
                        <Text style={styles.leaderFriendBadgeText}>FRIEND</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.playerBadges}>
                    <Text style={[styles.tierText, { color: tierColor }]}>
                      {tier}
                    </Text>
                    <Text style={styles.wlText}>
                      {player.wins}W · {player.losses}L
                    </Text>
                  </View>
                </View>
                <View style={styles.eloBlock}>
                  <Text style={styles.eloVal}>{player.eloRating}</Text>
                  <Text style={styles.eloLbl}>ELO</Text>
                </View>
              </Pressable>
            );
          })}
          {/* Show "Your Position" indicator if user is ranked but not visible in leaderboard */}
          {!showMyRank && myRank > 0 && (
            <View style={styles.yourPositionRow}>
              <Text style={styles.yourPositionRank}>#{myRank}</Text>
              <Ionicons name="person" size={16} color={Colors.muted} />
              <Text style={styles.yourPositionText}>YOU — HIDDEN</Text>
              <Text style={styles.yourPositionSub}>
                Go public + LocalPlus to appear
              </Text>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

// ─── Log Game ────────────────────────────────────────────────────────────────

type GameLog = {
  myScore: string;
  theirScore: string;
  opponentName: string;
  opponentId: string;
  courtId: string;
  note: string;
};

function LogGameView({
  currentUser,
  courts,
  bottom,
  localCourtId,
}: {
  currentUser: ReturnType<typeof useApp>["currentUser"];
  courts: ReturnType<typeof useApp>["courts"];
  bottom: number;
  localCourtId: string | null;
}) {
  const { friends } = useApp();

  const defaultCourtId = localCourtId ?? "";

  const [form, setForm] = useState<GameLog>({
    myScore: "",
    theirScore: "",
    opponentName: "",
    opponentId: "",
    courtId: defaultCourtId,
    note: "",
  });
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showOpponentPicker, setShowOpponentPicker] = useState(false);
  const [opponentQuery, setOpponentQuery] = useState("");
  const [discoveredOpponents, setDiscoveredOpponents] = useState<ProfileSearchResult[]>([]);

  const selectedCourt = courts.find((c) => c.id === form.courtId) ?? null;

  const isWin =
    form.myScore !== "" &&
    form.theirScore !== "" &&
    Number(form.myScore) > Number(form.theirScore);
  const isLoss =
    form.myScore !== "" &&
    form.theirScore !== "" &&
    Number(form.myScore) < Number(form.theirScore);

  const canSubmit =
    form.courtId !== "" &&
    form.myScore !== "" &&
    form.theirScore !== "" &&
    !submitting;

  useEffect(() => {
    if (!showOpponentPicker || !currentUser.id || currentUser.id === "guest") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const results = await searchProfiles(opponentQuery, currentUser.id);
      if (!cancelled) setDiscoveredOpponents(results);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showOpponentPicker, opponentQuery, currentUser.id]);

  const handleSubmit = async () => {
    if (!canSubmit || !currentUser.id || currentUser.id === "guest") return;
    setSubmitting(true);
    const myScore = Number(form.myScore);
    const theirScore = Number(form.theirScore);
    const ok = await logGame({
      courtId: form.courtId,
      createdBy: currentUser.id,
      scoreA: myScore,
      scoreB: theirScore,
      winnerSide: myScore >= theirScore ? "a" : "b",
      notes: form.note.trim() || null,
      opponentId: form.opponentId || null,
    });
    setSubmitting(false);
    if (!ok) return;
    setSubmitted(true);
    setTimeout(() => setSubmitted(false), 3000);
    setForm({
      myScore: "",
      theirScore: "",
      opponentName: "",
      opponentId: "",
      courtId: defaultCourtId,
      note: "",
    });
  };

  // Opponent typeahead: friends first, then discovered profiles
  const query = opponentQuery.toLowerCase().trim();
  const acceptedFriends = friends.filter((f) => f.status === "accepted");
  const matchedFriends = query
    ? acceptedFriends.filter((p) => p.displayName.toLowerCase().includes(query))
    : acceptedFriends;
  const friendIds = new Set(acceptedFriends.map((f) => f.id));
  const matchedOthers = discoveredOpponents.filter((p) => !friendIds.has(p.id));
  const opponentSuggestions: OpponentOption[] = [
    ...matchedFriends.map((f) => ({
      id: f.id,
      displayName: f.displayName,
      eloRating: f.eloRating,
      isFriend: true,
    })),
    ...matchedOthers.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      eloRating: p.eloRating,
      isFriend: false,
    })),
  ].slice(0, 10);

  const handleSelectOpponent = (player: OpponentOption) => {
    setForm((f) => ({ ...f, opponentName: player.displayName, opponentId: player.id }));
    setOpponentQuery("");
    setShowOpponentPicker(false);
  };

  const handleClearOpponent = () => {
    setForm((f) => ({ ...f, opponentName: "", opponentId: "" }));
    setOpponentQuery("");
  };

  if (submitted) {
    return (
      <View style={styles.successState}>
        <Text style={styles.successIcon}>✓</Text>
        <Text style={styles.successTitle}>GAME LOGGED</Text>
        <Text style={styles.successSub}>ELO will update after verification.</Text>
      </View>
    );
  }

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingBottom: Platform.OS === "web" ? 84 : bottom + 100,
        padding: 20,
        gap: 20,
      }}
      keyboardShouldPersistTaps="handled"
    >
      {/* Court */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>COURT</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.courtPills}>
          {courts.map((c) => (
            <Pressable
              key={c.id}
              style={[styles.courtPill, form.courtId === c.id && styles.courtPillActive]}
              onPress={() => setForm((f) => ({ ...f, courtId: c.id }))}
            >
              <Text style={[styles.courtPillText, form.courtId === c.id && styles.courtPillTextActive]}>
                {c.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {/* Sport (derived from selected court) */}
      {selectedCourt && (
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>SPORT</Text>
          <View style={styles.sportGrid}>
            <View style={[styles.sportOption, styles.sportOptionActive]}>
              <View
                style={[styles.sportOptionDot, { backgroundColor: getSportColor(selectedCourt.sport) }]}
              />
              <Text style={[styles.sportOptionText, styles.sportOptionTextActive]}>
                {selectedCourt.sport}
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* Opponent */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>OPPONENT</Text>
        <Pressable
          style={styles.opponentTrigger}
          onPress={() => setShowOpponentPicker((s) => !s)}
        >
          {form.opponentName ? (
            <View style={styles.opponentSelected}>
              <Text style={styles.opponentSelectedText}>{form.opponentName.toUpperCase()}</Text>
              <Pressable onPress={handleClearOpponent} hitSlop={8}>
                <Ionicons name="close" size={16} color={Colors.muted} />
              </Pressable>
            </View>
          ) : (
            <Text style={styles.opponentPlaceholder}>Select or type opponent name</Text>
          )}
          <Ionicons
            name={showOpponentPicker ? "chevron-up" : "chevron-down"}
            size={16}
            color={Colors.muted}
          />
        </Pressable>

        {showOpponentPicker && (
          <View style={styles.opponentDropdown}>
            <View style={styles.opponentSearch}>
              <Ionicons name="search" size={14} color={Colors.muted} />
              <TextInput
                style={styles.opponentSearchInput}
                value={opponentQuery}
                onChangeText={setOpponentQuery}
                placeholder="Type to search..."
                placeholderTextColor={Colors.mutedDark}
                autoFocus
                autoCapitalize="none"
              />
            </View>

            {matchedFriends.length > 0 && !query && (
              <Text style={styles.opponentSection}>YOUR FRIENDS</Text>
            )}
            {opponentSuggestions.map((p) => {
              const initials = p.displayName
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0])
                .join("")
                .toUpperCase();
              const tier = getEloTier(p.eloRating);
              return (
                <Pressable
                  key={p.id}
                  style={styles.opponentOption}
                  onPress={() => handleSelectOpponent(p)}
                >
                  <PlayerAvatar initials={initials} size={28} />
                  <View style={styles.opponentOptionInfo}>
                    <Text style={styles.opponentOptionName}>{p.displayName.toUpperCase()}</Text>
                    <Text style={styles.opponentOptionMeta}>
                      {tier} · {p.eloRating} ELO
                    </Text>
                  </View>
                  {p.isFriend && (
                    <View style={styles.opponentFriendBadge}>
                      <Text style={styles.opponentFriendBadgeText}>FRIEND</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}

            {opponentSuggestions.length === 0 && query.length > 0 && (
              <Text style={styles.opponentEmpty}>No players found</Text>
            )}
          </View>
        )}
      </View>

      {/* Score */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>FINAL SCORE</Text>
        <View style={styles.scoreRow}>
          <View style={styles.scoreBlock}>
            <Text style={styles.scorePlayerLabel}>{currentUser.name.split(" ")[0].toUpperCase()}</Text>
            <TextInput
              style={[
                styles.scoreInput,
                isWin && styles.scoreInputWin,
                isLoss && styles.scoreInputLoss,
              ]}
              value={form.myScore}
              onChangeText={(v) => setForm((f) => ({ ...f, myScore: v.replace(/\D/g, "") }))}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="—"
              placeholderTextColor={Colors.mutedDark}
            />
          </View>
          <Text style={styles.scoreDash}>:</Text>
          <View style={styles.scoreBlock}>
            <Text style={styles.scorePlayerLabel}>OPPONENT</Text>
            <TextInput
              style={[
                styles.scoreInput,
                isLoss && styles.scoreInputWin,
                isWin && styles.scoreInputLoss,
              ]}
              value={form.theirScore}
              onChangeText={(v) => setForm((f) => ({ ...f, theirScore: v.replace(/\D/g, "") }))}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="—"
              placeholderTextColor={Colors.mutedDark}
            />
          </View>
        </View>
        {(isWin || isLoss) && (
          <Text style={[styles.resultHint, { color: isWin ? Colors.win : Colors.loss }]}>
            {isWin ? "WIN — POSITIVE ELO CHANGE" : "LOSS — NEGATIVE ELO CHANGE"}
          </Text>
        )}
      </View>

      {/* Note */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>NOTES (optional)</Text>
        <TextInput
          style={[styles.textField, styles.textArea]}
          value={form.note}
          onChangeText={(v) => setForm((f) => ({ ...f, note: v }))}
          placeholder="How was the run?"
          placeholderTextColor={Colors.mutedDark}
          multiline
          numberOfLines={3}
        />
      </View>

      {/* Submit */}
      <Pressable
        style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
        onPress={handleSubmit}
        disabled={!canSubmit}
      >
        <Text style={[styles.submitBtnText, !canSubmit && styles.submitBtnTextDisabled]}>
          LOG GAME
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },

  // ── Header ──
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingHorizontal: 20,
    paddingBottom: 14,
    backgroundColor: Colors.surface,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  headerEyebrow: {
    fontFamily: Typography.bodyBold,
    fontSize: 9,
    color: Colors.accent,
    letterSpacing: 2.5,
    textTransform: "uppercase" as const,
    marginBottom: 2,
  },
  headerTitle: {
    fontFamily: Typography.heading,
    fontSize: 32,
    color: Colors.text,
    letterSpacing: 0.5,
    lineHeight: 34,
  },
  headerSub: {
    fontFamily: Typography.bodyMedium,
    fontSize: 9,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase" as const,
    marginTop: 2,
  },
  myRankBadge: {
    alignItems: "center",
    paddingBottom: 2,
  },
  myRankNum: {
    fontFamily: Typography.heading,
    fontSize: 22,
    color: Colors.accent,
    letterSpacing: 0.5,
    lineHeight: 24,
  },
  myRankNumDim: {
    color: Colors.muted,
  },
  myRankLabel: {
    fontFamily: Typography.bodyMedium,
    fontSize: 8,
    color: Colors.muted,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
  },

  // ── Hidden position indicator ──
  yourPositionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceHigh,
  },
  yourPositionRank: {
    fontFamily: Typography.heading,
    fontSize: 16,
    color: Colors.muted,
    width: 28,
    textAlign: "center" as const,
  },
  yourPositionText: {
    fontFamily: Typography.heading,
    fontSize: 13,
    color: Colors.muted,
    letterSpacing: 0.5,
    flex: 1,
  },
  yourPositionSub: {
    fontFamily: Typography.bodyMedium,
    fontSize: 9,
    color: Colors.mutedDark,
    letterSpacing: 1,
    textTransform: "uppercase" as const,
  },

  // ── Tabs ──
  tabRow: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  tabBtnActive: { borderBottomColor: Colors.accent },
  tabBtnText: {
    fontFamily: Typography.heading,
    fontSize: 12,
    color: Colors.muted,
    letterSpacing: 2,
  },
  tabBtnTextActive: { color: Colors.text },

  // ── Filters ──
  filtersRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  scopeToggle: {
    flexDirection: "row",
    borderWidth: 0.5,
    borderColor: Colors.border,
    alignSelf: "flex-start",
    borderRadius: Radius.xs,
    overflow: "hidden",
  },
  scopeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  scopeBtnActive: { backgroundColor: Colors.surfaceHigh },
  scopeBtnText: {
    fontFamily: Typography.heading,
    fontSize: 10,
    color: Colors.muted,
    letterSpacing: 1.5,
  },
  scopeBtnTextActive: { color: Colors.text },
  sportPills: { gap: 6, alignItems: "center" },
  sportPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 0.5,
    borderColor: Colors.border,
    borderRadius: Radius.xs,
  },
  sportPillActive: {
    backgroundColor: Colors.accentDim,
    borderColor: Colors.accent,
  },
  sportPillText: {
    fontFamily: Typography.bodyMedium,
    fontSize: 11,
    color: Colors.muted,
  },
  sportPillTextActive: { color: Colors.accent },
  scopeLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  scopeDot: { width: 6, height: 6, borderRadius: 3 },
  scopeLabelText: {
    fontFamily: Typography.bodyBold,
    fontSize: 10,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase" as const,
  },

  // ── Leaderboard Row ──
  leaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  leaderRowFirst: { backgroundColor: `${Colors.accent}08` },
  rank: {
    fontFamily: Typography.heading,
    fontSize: 18,
    color: Colors.muted,
    width: 28,
    textAlign: "center" as const,
  },
  rankTop: { color: Colors.text, fontSize: 22 },
  playerInfo: { flex: 1 },
  playerNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
  },
  playerName: {
    fontFamily: Typography.heading,
    fontSize: 14,
    color: Colors.text,
    letterSpacing: 0.3,
    flex: 1,
  },
  playerBadges: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  tierText: {
    fontFamily: Typography.bodyBold,
    fontSize: 9,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
  },
  sportText: {
    fontFamily: Typography.bodyBold,
    fontSize: 9,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
  },
  wlText: {
    fontFamily: Typography.body,
    fontSize: 10,
    color: Colors.muted,
  },
  eloBlock: { alignItems: "flex-end" },
  eloVal: {
    fontFamily: Typography.heading,
    fontSize: 20,
    color: Colors.text,
    lineHeight: 22,
  },
  eloLbl: {
    fontFamily: Typography.bodyMedium,
    fontSize: 8,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase" as const,
  },
  leaderFriendBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 0.5,
    borderColor: Colors.win,
    borderRadius: 2,
  },
  leaderFriendBadgeText: {
    fontFamily: Typography.bodyBold,
    fontSize: 7,
    color: Colors.win,
    letterSpacing: 0.5,
  },
  emptyState: {
    paddingVertical: 64,
    alignItems: "center",
  },
  emptyText: {
    fontFamily: Typography.bodyMedium,
    fontSize: 12,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase" as const,
  },

  // ── Log Game ──
  fieldGroup: { gap: 8 },
  fieldLabel: {
    fontFamily: Typography.heading,
    fontSize: 10,
    color: Colors.muted,
    letterSpacing: 2.5,
    textTransform: "uppercase" as const,
  },
  sportGrid: { flexDirection: "row", gap: 10 },
  sportOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 0.5,
    borderColor: Colors.border,
    padding: 14,
    borderRadius: Radius.xs,
    backgroundColor: Colors.surface,
  },
  sportOptionActive: {
    borderColor: Colors.accent,
    backgroundColor: Colors.accentDim,
  },
  sportOptionDot: { width: 8, height: 8, borderRadius: 4 },
  sportOptionText: {
    fontFamily: Typography.heading,
    fontSize: 12,
    color: Colors.muted,
    letterSpacing: 1,
  },
  sportOptionTextActive: { color: Colors.text },

  scoreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  scoreBlock: { flex: 1, alignItems: "center", gap: 6 },
  scorePlayerLabel: {
    fontFamily: Typography.bodyMedium,
    fontSize: 9,
    color: Colors.muted,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
  },
  scoreInput: {
    fontFamily: Typography.heading,
    fontSize: 48,
    color: Colors.text,
    textAlign: "center" as const,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    width: "100%",
    paddingVertical: 4,
    lineHeight: 56,
  },
  scoreInputWin: { borderBottomColor: Colors.win, color: Colors.win },
  scoreInputLoss: { borderBottomColor: Colors.loss, color: Colors.loss },
  scoreDash: {
    fontFamily: Typography.heading,
    fontSize: 28,
    color: Colors.mutedDark,
  },
  resultHint: {
    fontFamily: Typography.bodyBold,
    fontSize: 10,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
    textAlign: "center" as const,
    marginTop: 4,
  },

  textField: {
    borderWidth: 0.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xs,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: Typography.body,
    fontSize: 14,
    color: Colors.text,
  },
  textArea: { height: 80, textAlignVertical: "top" as const },

  courtPills: { gap: 8, paddingVertical: 4 },
  courtPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 0.5,
    borderColor: Colors.border,
    borderRadius: Radius.xs,
    backgroundColor: Colors.surface,
  },
  courtPillActive: {
    borderColor: Colors.text,
    backgroundColor: Colors.surfaceHigh,
  },
  courtPillText: {
    fontFamily: Typography.bodyMedium,
    fontSize: 12,
    color: Colors.muted,
  },
  courtPillTextActive: { color: Colors.text },

  submitBtn: {
    backgroundColor: Colors.accent,
    padding: 16,
    alignItems: "center",
    borderRadius: Radius.xs,
    marginTop: 8,
  },
  submitBtnDisabled: {
    backgroundColor: Colors.surfaceHigh,
  },
  submitBtnText: {
    fontFamily: Typography.heading,
    fontSize: 15,
    color: Colors.black,
    letterSpacing: 2,
  },
  submitBtnTextDisabled: { color: Colors.muted },

  successState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  successIcon: {
    fontFamily: Typography.heading,
    fontSize: 48,
    color: Colors.win,
  },
  successTitle: {
    fontFamily: Typography.heading,
    fontSize: 24,
    color: Colors.text,
    letterSpacing: 3,
  },
  successSub: {
    fontFamily: Typography.body,
    fontSize: 13,
    color: Colors.muted,
  },

  // Opponent selector
  opponentTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 0.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xs,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
  },
  opponentSelected: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  opponentSelectedText: {
    fontFamily: Typography.heading,
    fontSize: 14,
    color: Colors.text,
    letterSpacing: 0.5,
  },
  opponentPlaceholder: {
    fontFamily: Typography.body,
    fontSize: 14,
    color: Colors.mutedDark,
  },
  opponentDropdown: {
    borderWidth: 0.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginTop: 6,
    maxHeight: 280,
    overflow: "hidden",
  },
  opponentSearch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  opponentSearchInput: {
    flex: 1,
    fontFamily: Typography.bodyMedium,
    fontSize: 13,
    color: Colors.text,
    paddingVertical: 2,
  },
  opponentSection: {
    fontFamily: Typography.bodyBold,
    fontSize: 9,
    color: Colors.muted,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
  },
  opponentOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  opponentOptionInfo: { flex: 1 },
  opponentOptionName: {
    fontFamily: Typography.bodyBold,
    fontSize: 13,
    color: Colors.text,
    letterSpacing: 0.3,
  },
  opponentOptionMeta: {
    fontFamily: Typography.bodyMedium,
    fontSize: 10,
    color: Colors.muted,
    marginTop: 1,
  },
  opponentFriendBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 0.5,
    borderColor: Colors.win,
  },
  opponentFriendBadgeText: {
    fontFamily: Typography.bodyBold,
    fontSize: 8,
    color: Colors.win,
    letterSpacing: 1,
  },
  opponentEmpty: {
    fontFamily: Typography.bodyMedium,
    fontSize: 12,
    color: Colors.muted,
    textAlign: "center",
    paddingVertical: 20,
  },
});
