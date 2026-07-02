import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import {
  Court,
  CourtSport,
  FeedItem,
  GameRun,
  MatchResult,
  Player,
  SAMPLE_COURTS,
  SAMPLE_FEED,
  SAMPLE_RUNS,
  getEloTier,
} from "@/constants/data";
import { useAuth } from "@/context/AuthContext";
import {
  checkInToCourt,
  checkOutOfCourt,
  fetchActiveCheckInForUser,
  fetchCheckInCountForUser,
  fetchOpenCheckInCountsForCourts,
} from "@/services/checkInService";
import { fetchCourtsFromSupabase, insertCourtToSupabase } from "@/services/courtService";
import {
  fetchFriendships,
  removeFriendship,
  sendFriendRequest,
  type FriendProfile,
} from "@/services/friendService";
import { fetchIsLocalPlus, updateLocalCourt } from "@/services/profileService";

export type Visibility = "public" | "friends" | "private";

const GUEST_PLAYER: Player = {
  id: "guest",
  name: "Guest",
  elo: 1200,
  tier: getEloTier(1200),
  avatar: "GU",
  wins: 0,
  losses: 0,
  checkIns: 0,
  memberSince: new Date().toISOString(),
  visibility: "public",
  isLocalPlus: false,
  friendIds: [],
};

function avatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

interface AppContextValue {
  currentUser: Player;
  courts: Court[];
  checkedInCourtId: string | null;
  lastVisitedCourtId: string | null;
  localCourtId: string | null;
  runs: GameRun[];
  feed: FeedItem[];
  matches: MatchResult[];
  isLocalPlus: boolean;
  visibility: Visibility;
  friends: FriendProfile[];
  preferredSport: CourtSport | null;
  preferredCourtId: string | null;
  isSignedIn: boolean;
  checkIn: (courtId: string) => Promise<void>;
  checkOut: () => Promise<void>;
  visitCourt: (courtId: string) => Promise<void>;
  joinRun: (runId: string, team: "A" | "B") => void;
  hypeItem: (feedId: string) => void;
  addMatchResult: (result: MatchResult) => void;
  recordResult: (runId: string, winner: "A" | "B") => void;
  recordWin: (runId: string, eloDelta: number) => void;
  recordLoss: (runId: string, eloDelta: number) => void;
  addCourt: (court: Partial<Court> & { name: string; sport: CourtSport; latitude: number; longitude: number; verificationPhoto?: string }) => Promise<Court | null>;
  setLocalCourt: (courtId: string) => Promise<void>;
  setVisibility: (v: Visibility) => Promise<void>;
  setPreferredSport: (sport: CourtSport | null) => Promise<void>;
  setPreferredCourtId: (courtId: string | null) => Promise<void>;
  addFriend: (playerId: string) => Promise<void>;
  removeFriend: (friendshipId: string) => Promise<void>;
  isFriend: (playerId: string) => boolean;
  refreshFriends: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const STORAGE_KEYS = {
  lastVisitedCourtId: "localcheck:lastVisitedCourtId",
  feed: "localcheck:feed",
  matches: "localcheck:matches",
  courts: "localcheck:courts",
  visibility: "localcheck:visibility",
  preferredSport: "localcheck:preferredSport",
  preferredCourtId: "localcheck:preferredCourtId",
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();

  const [currentUser, setCurrentUser] = useState<Player>(GUEST_PLAYER);
  const [courts, setCourts] = useState<Court[]>(SAMPLE_COURTS);
  const [usingLiveCourts, setUsingLiveCourts] = useState(false);
  const [checkedInCourtId, setCheckedInCourtId] = useState<string | null>(null);
  const [lastVisitedCourtId, setLastVisitedCourtId] = useState<string | null>(null);
  const [runs, setRuns] = useState<GameRun[]>(SAMPLE_RUNS);
  const [feed, setFeed] = useState<FeedItem[]>(SAMPLE_FEED);
  const [matches, setMatches] = useState<MatchResult[]>([]);
  const [isLocalPlus, setIsLocalPlus] = useState<boolean>(false);
  const [visibility, setVisibilityState] = useState<Visibility>("public");
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [preferredSport, setPreferredSportState] = useState<CourtSport | null>(null);
  const [preferredCourtId, setPreferredCourtIdState] = useState<string | null>(null);

  const localCourtId = profile?.local_court_id ?? null;
  const isSignedIn = !!user && !!profile;

  // Load courts (Supabase first, sample fallback), plus local UI prefs.
  useEffect(() => {
    (async () => {
      try {
        const [lastVisitedRaw, feedRaw, courtsRaw, visibilityRaw, preferredSportRaw, preferredCourtIdRaw] =
          await Promise.all([
            AsyncStorage.getItem(STORAGE_KEYS.lastVisitedCourtId),
            AsyncStorage.getItem(STORAGE_KEYS.feed),
            AsyncStorage.getItem(STORAGE_KEYS.courts),
            AsyncStorage.getItem(STORAGE_KEYS.visibility),
            AsyncStorage.getItem(STORAGE_KEYS.preferredSport),
            AsyncStorage.getItem(STORAGE_KEYS.preferredCourtId),
          ]);
        if (lastVisitedRaw) setLastVisitedCourtId(lastVisitedRaw);
        if (feedRaw) setFeed(JSON.parse(feedRaw));

        const remoteCourts = await fetchCourtsFromSupabase();
        const baseCourts = remoteCourts ?? SAMPLE_COURTS;
        setUsingLiveCourts(!!remoteCourts);
        if (courtsRaw && !remoteCourts) {
          const saved: Court[] = JSON.parse(courtsRaw);
          const baseIds = new Set(baseCourts.map((c) => c.id));
          const userAdded = saved.filter((c) => !baseIds.has(c.id));
          setCourts(userAdded.length > 0 ? [...baseCourts, ...userAdded] : baseCourts);
        } else {
          setCourts(baseCourts);
        }

        if (visibilityRaw) setVisibilityState(visibilityRaw as Visibility);
        if (preferredSportRaw) setPreferredSportState(preferredSportRaw as CourtSport);
        if (preferredCourtIdRaw) setPreferredCourtIdState(preferredCourtIdRaw);
      } catch {}
    })();
  }, []);

  // Whenever we get a live courts list, refresh active check-in counts.
  useEffect(() => {
    if (!usingLiveCourts || courts.length === 0) return;
    (async () => {
      const ids = courts.map((c) => c.id);
      const counts = await fetchOpenCheckInCountsForCourts(ids);
      if (Object.keys(counts).length === 0) return;
      setCourts((prev) => prev.map((c) => ({ ...c, activeCount: counts[c.id] ?? 0 })));
    })();
    // Only re-run when the set of court ids meaningfully changes (initial load).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usingLiveCourts, courts.length]);

  // Sync currentUser from the authenticated Supabase profile (real data).
  useEffect(() => {
    if (!user || !profile) {
      setCurrentUser(GUEST_PLAYER);
      setCheckedInCourtId(null);
      setFriends([]);
      setIsLocalPlus(false);
      return;
    }

    (async () => {
      const [checkInCount, activeCourtId, localPlus] = await Promise.all([
        fetchCheckInCountForUser(profile.id),
        fetchActiveCheckInForUser(profile.id),
        fetchIsLocalPlus(profile.id),
      ]);
      setCheckedInCourtId(activeCourtId);
      setIsLocalPlus(localPlus);
      setCurrentUser({
        id: profile.id,
        name: profile.display_name,
        elo: profile.elo_rating,
        tier: getEloTier(profile.elo_rating),
        avatar: avatarInitials(profile.display_name),
        wins: profile.wins,
        losses: profile.losses,
        checkIns: checkInCount,
        courtId: profile.local_court_id ?? undefined,
        memberSince: profile.created_at,
        visibility,
        isLocalPlus: localPlus,
        friendIds: [],
      });
    })();
  }, [user, profile]);

  const refreshFriends = useCallback(async () => {
    if (!profile) {
      setFriends([]);
      return;
    }
    const list = await fetchFriendships(profile.id);
    setFriends(list);
  }, [profile]);

  useEffect(() => {
    refreshFriends();
  }, [refreshFriends]);

  const checkIn = useCallback(
    async (courtId: string) => {
      if (!profile) return;
      const result = await checkInToCourt(profile.id, courtId);
      if (!result) return;

      const prevCourtId = checkedInCourtId;
      setCourts((prev) =>
        prev.map((c) => {
          if (c.id === prevCourtId && prevCourtId !== courtId) {
            return { ...c, activeCount: Math.max(0, c.activeCount - 1) };
          }
          if (c.id === courtId) {
            return { ...c, activeCount: c.activeCount + 1 };
          }
          return c;
        })
      );
      setCheckedInCourtId(courtId);
      setLastVisitedCourtId(courtId);
      await AsyncStorage.setItem(STORAGE_KEYS.lastVisitedCourtId, courtId);

      const court = courts.find((c) => c.id === courtId);
      const newFeedItem: FeedItem = {
        id: `f${Date.now()}`,
        type: "checkin",
        playerId: currentUser.id,
        playerName: currentUser.name.toUpperCase(),
        courtName: court?.name.toUpperCase() ?? courtId.toUpperCase(),
        courtId,
        sport: court?.sport,
        message: `${currentUser.name.toUpperCase()} CHECKED INTO ${court?.name.toUpperCase() ?? courtId.toUpperCase()}`,
        timestamp: "JUST NOW",
        hypeCount: 0,
      };
      setFeed((prev) => {
        const updated = [newFeedItem, ...prev];
        AsyncStorage.setItem(STORAGE_KEYS.feed, JSON.stringify(updated));
        return updated;
      });
      setCurrentUser((prev) => ({ ...prev, checkIns: prev.checkIns + 1 }));
    },
    [checkedInCourtId, courts, currentUser, profile]
  );

  const checkOut = useCallback(async () => {
    if (!profile || !checkedInCourtId) return;
    const ok = await checkOutOfCourt(profile.id);
    if (!ok) return;
    setCourts((prev) =>
      prev.map((c) =>
        c.id === checkedInCourtId ? { ...c, activeCount: Math.max(0, c.activeCount - 1) } : c
      )
    );
    setCheckedInCourtId(null);
  }, [checkedInCourtId, profile]);

  const visitCourt = useCallback(async (courtId: string) => {
    setLastVisitedCourtId(courtId);
    await AsyncStorage.setItem(STORAGE_KEYS.lastVisitedCourtId, courtId);
  }, []);

  const addCourt = useCallback(
    async (
      court: Partial<Court> & { name: string; sport: CourtSport; latitude: number; longitude: number; verificationPhoto?: string }
    ): Promise<Court | null> => {
      if (!profile) return null;
      const inserted = await insertCourtToSupabase({
        name: court.name,
        sport: court.sport,
        latitude: court.latitude,
        longitude: court.longitude,
        addedBy: profile.id,
      });
      if (!inserted) return null;

      setCourts((prev) => [...prev, inserted]);

      const newFeedItem: FeedItem = {
        id: `f${Date.now()}`,
        type: "new_court",
        playerId: profile.id,
        playerName: "YOU",
        courtName: inserted.name.toUpperCase(),
        courtId: inserted.id,
        sport: inserted.sport,
        message: `YOU ADDED ${inserted.name.toUpperCase()} TO THE MAP`,
        timestamp: "JUST NOW",
        hypeCount: 0,
      };
      setFeed((prev) => {
        const updated = [newFeedItem, ...prev];
        AsyncStorage.setItem(STORAGE_KEYS.feed, JSON.stringify(updated));
        return updated;
      });
      return inserted;
    },
    [profile]
  );

  const setLocalCourt = useCallback(
    async (courtId: string) => {
      if (!profile) return;
      const ok = await updateLocalCourt(profile.id, courtId);
      if (!ok) return;
      setCurrentUser((prev) => ({ ...prev, courtId }));
    },
    [profile]
  );

  const setVisibility = useCallback(async (v: Visibility) => {
    setVisibilityState(v);
    setCurrentUser((prev) => ({ ...prev, visibility: v }));
    await AsyncStorage.setItem(STORAGE_KEYS.visibility, v);
  }, []);

  const setPreferredSport = useCallback(async (sport: CourtSport | null) => {
    setPreferredSportState(sport);
    if (sport) {
      await AsyncStorage.setItem(STORAGE_KEYS.preferredSport, sport);
    } else {
      await AsyncStorage.removeItem(STORAGE_KEYS.preferredSport);
    }
  }, []);

  const setPreferredCourtId = useCallback(async (courtId: string | null) => {
    setPreferredCourtIdState(courtId);
    if (courtId) {
      await AsyncStorage.setItem(STORAGE_KEYS.preferredCourtId, courtId);
    } else {
      await AsyncStorage.removeItem(STORAGE_KEYS.preferredCourtId);
    }
  }, []);

  const addFriend = useCallback(
    async (playerId: string) => {
      if (!profile) return;
      const ok = await sendFriendRequest(profile.id, playerId);
      if (ok) await refreshFriends();
    },
    [profile, refreshFriends]
  );

  const removeFriend = useCallback(
    async (friendshipId: string) => {
      const ok = await removeFriendship(friendshipId);
      if (ok) await refreshFriends();
    },
    [refreshFriends]
  );

  const isFriend = useCallback(
    (playerId: string) => friends.some((f) => f.id === playerId && f.status === "accepted"),
    [friends]
  );

  const joinRun = useCallback(
    (runId: string, team: "A" | "B") => {
      setRuns((prev) =>
        prev.map((run) => {
          if (run.id !== runId) return run;
          const key = team === "A" ? "teamA" : "teamB";
          const arr = [...run[key]];
          const emptyIdx = arr.findIndex((p) => p === null);
          if (emptyIdx === -1) return run;
          arr[emptyIdx] = currentUser;
          return { ...run, [key]: arr };
        })
      );
    },
    [currentUser]
  );

  const hypeItem = useCallback((feedId: string) => {
    setFeed((prev) =>
      prev.map((item) => (item.id === feedId ? { ...item, hypeCount: item.hypeCount + 1 } : item))
    );
  }, []);

  const addMatchResult = useCallback((result: MatchResult) => {
    setMatches((prev) => {
      const updated = [result, ...prev];
      AsyncStorage.setItem(STORAGE_KEYS.matches, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const recordResult = useCallback(
    (runId: string, winner: "A" | "B") => {
      const run = runs.find((r) => r.id === runId);
      if (!run) return;
      const isOnTeamA = run.teamA.some((p) => p?.id === currentUser.id);
      const isWin = (winner === "A" && isOnTeamA) || (winner === "B" && !isOnTeamA);
      const delta = 15;
      if (isWin) recordWin(runId, delta);
      else recordLoss(runId, delta);
    },
    [runs, currentUser]
  );

  const recordWin = useCallback(
    (runId: string, eloDelta: number) => {
      const run = runs.find((r) => r.id === runId);
      setCurrentUser((prev) => ({
        ...prev,
        elo: prev.elo + eloDelta,
        wins: prev.wins + 1,
        tier: getEloTier(prev.elo + eloDelta),
      }));
      addMatchResult({
        id: `m${Date.now()}`,
        date: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }).toUpperCase(),
        courtName: run?.courtName.toUpperCase() ?? "UNKNOWN",
        sport: run?.sport ?? "BASKETBALL",
        result: "WIN",
        eloDelta,
        teamScore: "21",
        opposingScore: "14",
      });
    },
    [runs, addMatchResult]
  );

  const recordLoss = useCallback(
    (runId: string, eloDelta: number) => {
      const run = runs.find((r) => r.id === runId);
      setCurrentUser((prev) => ({
        ...prev,
        elo: Math.max(0, prev.elo - eloDelta),
        losses: prev.losses + 1,
        tier: getEloTier(Math.max(0, prev.elo - eloDelta)),
      }));
      addMatchResult({
        id: `m${Date.now()}`,
        date: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }).toUpperCase(),
        courtName: run?.courtName.toUpperCase() ?? "UNKNOWN",
        sport: run?.sport ?? "BASKETBALL",
        result: "LOSS",
        eloDelta: -eloDelta,
        teamScore: "11",
        opposingScore: "21",
      });
    },
    [runs, addMatchResult]
  );

  return (
    <AppContext.Provider
      value={{
        currentUser,
        courts,
        checkedInCourtId,
        lastVisitedCourtId,
        localCourtId,
        runs,
        feed,
        matches,
        isLocalPlus,
        visibility,
        friends,
        preferredSport,
        preferredCourtId,
        isSignedIn,
        checkIn,
        checkOut,
        visitCourt,
        joinRun,
        hypeItem,
        addMatchResult,
        recordResult,
        recordWin,
        recordLoss,
        addCourt,
        setLocalCourt,
        setVisibility,
        setPreferredSport,
        setPreferredCourtId,
        addFriend,
        removeFriend,
        isFriend,
        refreshFriends,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
