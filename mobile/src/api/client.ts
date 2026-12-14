// Expo exposes EXPO_PUBLIC_-prefixed env vars to client code with no extra
// config. Defaults to the Android emulator's loopback alias; override with
// EXPO_PUBLIC_API_URL for a device, simulator, or deployed backend.
const BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  method: string,
  path: string,
  { token, body }: { token?: string | null; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (json as { error?: string }).error || `request failed (${res.status})`);
  }
  return json as T;
}

export const api = {
  signup: (email: string, password: string) =>
    request<{ token: string; userId: string }>('POST', '/auth/signup', { body: { email, password } }),
  login: (email: string, password: string) =>
    request<{ token: string; userId: string }>('POST', '/auth/login', { body: { email, password } }),

  onboardingStart: (token: string) =>
    request<OnboardingState>('POST', '/onboarding/start', { token }),
  onboardingAnswer: (token: string, sessionId: string, field: string, value: unknown) =>
    request<OnboardingState>('POST', '/onboarding/answer', { token, body: { sessionId, field, value } }),
  onboardingAnswerFreeText: (token: string, sessionId: string, field: string, freeText: string) =>
    request<OnboardingState>('POST', '/onboarding/answer', { token, body: { sessionId, field, freeText } }),
  onboardingStatus: (token: string) =>
    request<{ onboardingCompleted: boolean }>('GET', '/onboarding/status', { token }),

  generateRoutine: (token: string, routineType: string, durationMin?: number) =>
    request<RoutineResponse>('POST', '/routines/generate', { token, body: { routineType, durationMin } }),
  listRoutines: (token: string) => request<{ routines: Routine[] }>('GET', '/routines', { token }),
  getRoutine: (token: string, id: string) => request<RoutineResponse>('GET', `/routines/${id}`, { token }),

  startSession: (token: string, routineId: string) =>
    request<{ sessionLog: SessionLog }>('POST', '/sessions', { token, body: { routineId } }),
  completeSession: (token: string, id: string, payload: CompleteSessionPayload) =>
    request<{ sessionLog: SessionLog; adaptationState: unknown }>('POST', `/sessions/${id}/complete`, { token, body: payload }),

  meditationCategories: (token: string) => request<{ categories: string[] }>('GET', '/meditations/categories', { token }),
  generateMeditation: (token: string, category: string, durationSec: number) =>
    request<{ meditation: Meditation; lines: { atSec: number; text: string }[] }>('POST', '/meditations/generate', {
      token, body: { category, durationSec },
    }),
  completeMeditation: (token: string, id: string) =>
    request<{ ok: true }>('POST', `/meditations/${id}/complete`, { token }),

  progressDashboard: (token: string, days = 30) =>
    request<ProgressDashboard>('GET', `/progress/dashboard?days=${days}`, { token }),

  notificationSuggestions: (token: string) =>
    request<{ suggestions: NotificationSuggestion[] }>('GET', '/notifications/suggestions', { token }),
  registerPushToken: (token: string, pushToken: string, platform: string) =>
    request<{ ok: true }>('POST', '/notifications/register-token', { token, body: { token: pushToken, platform } }),
  setReminderPreference: (token: string, remindersEnabled: boolean) =>
    request<{ remindersEnabled: boolean }>('PATCH', '/notifications/preferences', { token, body: { remindersEnabled } }),

  sendFriendRequest: (token: string, email: string) =>
    request<{ friendship: Friendship }>('POST', '/social/friends/request', { token, body: { email } }),
  friendRequests: (token: string) => request<{ requests: FriendRequest[] }>('GET', '/social/friends/requests', { token }),
  acceptFriendRequest: (token: string, friendshipId: string) =>
    request<{ friendship: Friendship }>('POST', `/social/friends/${friendshipId}/accept`, { token }),
  declineFriendRequest: (token: string, friendshipId: string) =>
    request<{ ok: true }>('POST', `/social/friends/${friendshipId}/decline`, { token }),
  friends: (token: string) => request<{ friends: Friend[] }>('GET', '/social/friends', { token }),
  leaderboard: (token: string) => request<{ leaderboard: LeaderboardEntry[] }>('GET', '/social/leaderboard', { token }),

  getAvatar: (token: string) => request<{ avatarPreference: AvatarPreference }>('GET', '/profile/avatar', { token }),
  saveAvatar: (token: string, avatarUrl: string) =>
    request<{ avatarPreference: AvatarPreference }>('PATCH', '/profile/avatar', { token, body: { avatarUrl } }),

  myOrgs: (token: string) => request<{ organizations: OrgMembership[] }>('GET', '/orgs/mine', { token }),
  roster: (token: string, orgId: string) => request<{ roster: RosterAthlete[] }>('GET', `/orgs/${orgId}/roster`, { token }),
  athleteDetail: (token: string, orgId: string, userId: string) =>
    request<AthleteDetail>('GET', `/orgs/${orgId}/athletes/${userId}`, { token }),

  generatePlan: (token: string, routineType?: string) =>
    request<{ plan: TrainingPlan; days: TrainingPlanDay[] }>('POST', '/plans/generate', { token, body: { routineType } }),
  currentPlan: (token: string) => request<{ plan: TrainingPlan | null; days: TrainingPlanDay[] }>('GET', '/plans/current', { token }),
  generatePlanDayRoutine: (token: string, dayId: string) =>
    request<RoutineResponse>('POST', `/plans/days/${dayId}/generate-routine`, { token }),
  linkPlanDaySession: (token: string, dayId: string, sessionLogId: string) =>
    request<{ day: TrainingPlanDay }>('POST', `/plans/days/${dayId}/link-session`, { token, body: { sessionLogId } }),
  submitCheckin: (token: string, sorenessText: string) =>
    request<{ checkin: DailyCheckin; adaptationState: unknown; sorenessUnavailable: boolean }>(
      'POST', '/plans/checkins', { token, body: { sorenessText } }
    ),
  checkins: (token: string) => request<{ checkins: DailyCheckin[] }>('GET', '/plans/checkins', { token }),

  mobilityTestPoses: (token: string) => request<{ poses: MobilityTestPose[] }>('GET', '/mobility/test-poses', { token }),
  // poseOnlyFrames: extra frames (e.g. for postural_sway_proxy_pct, which needs several frames
  // spread across a clip to mean anything) that feed numeric pose estimation only -- never sent
  // to the vision-LLM call server-side, so they add no vision-API cost.
  submitMobilityTest: (token: string, photos: MobilityPhoto[], poseOnlyFrames: MobilityPhoto[] = []) =>
    request<MobilityTestSubmitResult>('POST', '/mobility/tests', { token, body: { photos, poseOnlyFrames } }),
  mobilityTests: (token: string) => request<{ tests: MobilityTest[] }>('GET', '/mobility/tests', { token }),
  latestMobilityTest: (token: string) => request<{ test: MobilityTest | null }>('GET', '/mobility/tests/latest', { token }),

  screeningQuestions: (token: string) => request<{ questions: ScreeningQuestion[] }>('GET', '/mobility/screening-questions', { token }),
  submitScreening: (token: string, answers: ScreeningAnswers) =>
    request<{ screening: { id: string; answers: ScreeningAnswers; created_at: string } }>('POST', '/mobility/screening', { token, body: { answers } }),
  latestScreening: (token: string) =>
    request<{ screening: { id: string; answers: ScreeningAnswers; created_at: string } | null }>('GET', '/mobility/screening/latest', { token }),
};

export type NotificationSuggestion = {
  id: string;
  type: string;
  priority: number;
  message: string;
};

export type Friendship = { id: string; requester_id: string; addressee_id: string; status: string };
export type FriendRequest = { id: string; requester_user_id: string; display_name: string; email: string; created_at: string };
export type Friend = { friendship_id: string; friend_user_id: string; display_name: string };
export type LeaderboardEntry = { user_id: string; display_name: string; streak_days: number; workout_minutes: string; isYou: boolean };

export type OnboardingField = {
  key: string;
  prompt: string;
  type: 'number' | 'text' | 'multi_text' | 'single_select' | 'multi_select' | 'scale';
  options?: string[];
  min?: number;
  max?: number;
};

export type YogaLevel = { level: string; label: string; tagline: string; cautious: boolean };

export type AvatarPreference = { instructorGender?: string; avatarUrl?: string };

export type OnboardingState = {
  done: boolean;
  sessionId: string;
  question?: OnboardingField;
  progress?: { answered: number; total: number };
  yogaLevel?: YogaLevel;
  aiModeEnabled?: boolean;
};

// Mirrors backend/src/data/preMobilityScreening.js's shape (minus `mapsTo`, which the server
// strips before serving -- internal documentation, not something the client needs).
export type ScreeningQuestion = {
  key: string;
  section: string;
  type: 'multi_select' | 'single_select' | 'scale_group' | 'free_response';
  prompt: string;
  options?: string[];
  groups?: string[];
  min?: number;
  max?: number;
};

// Keyed by ScreeningQuestion.key; value shape depends on that question's type (string[] for
// multi_select, string for single_select, Record<string, number> for scale_group, string for
// free_response) -- same loosely-typed-by-design contract the backend's own validation enforces
// per-question rather than per-type-in-TypeScript.
export type ScreeningAnswers = Record<string, unknown>;

export type Pose = {
  id: string;
  slug: string;
  name: string;
  sanskrit_name: string | null;
  category: string;
  difficulty: string;
  benefits: string[];
  breathing_cue: string | null;
  alignment_cues: string[];
  beginner_modifications: string[];
};

export type Routine = {
  id: string;
  type: string;
  title: string;
  goal_tags: string[];
  total_duration_sec: number;
  created_at: string;
};

export type RoutineItem = { id: string; sequence_index: number; duration_sec: number; pose: Pose };
export type RoutineResponse = { routine: Routine; items: RoutineItem[] };

export type SessionLog = {
  id: string;
  routine_id: string;
  completion_pct: string | number;
  completed_at: string | null;
};

export type CompleteSessionPayload = {
  completionPct: number;
  skippedPoseIds?: string[];
  painReported?: Record<string, number>;
  difficultyFeedback?: 'too_easy' | 'just_right' | 'too_hard';
  enjoymentRating?: number;
  notes?: string;
  avgHeartRate?: number;
  maxHeartRate?: number;
};

export type Meditation = { id: string; category: string; goal: string; duration_sec: number; script: string };

export type ProgressDay = {
  metric_date: string;
  flexibility_score: string | null;
  mobility_score: string | null;
  balance_score: string | null;
  strength_score: string | null;
  mood_score: string | null;
  stress_score: string | null;
  meditation_minutes: string;
  workout_minutes: string;
  streak_days: number;
  avg_heart_rate: string | null;
};

export type ProgressDashboard = {
  days: ProgressDay[];
  currentStreak: number;
  totals: { workoutMinutes: number; meditationMinutes: number };
};

export type OrgMembership = { id: string; name: string; role: 'coach' | 'athlete'; athlete_count: number; created_at: string };

export type RosterAthlete = {
  user_id: string;
  email: string;
  display_name: string | null;
  sport: string | null;
  athletic_position: string | null;
  season_phase: string | null;
  primary_athletic_goal: string | null;
  yoga_level: string | null;
  onboarding_completed: boolean;
  daysSinceLastSession: number | null;
  needsAttention: boolean;
  attentionReasons: string[];
};

export type PlanAdherence = {
  startDate: string;
  endDate: string;
  status: string;
  totalDays: number;
  completedDays: number;
};

export type AthleteDetail = {
  profile: {
    email: string;
    display_name: string | null;
    sport: string | null;
    athletic_position: string | null;
    season_phase: string | null;
    primary_athletic_goal: string | null;
    yoga_level: string | null;
    fitness_level: string | null;
    yoga_experience: string | null;
    current_flexibility: string | null;
    current_mobility: string | null;
    current_injuries: string[];
    joint_pain: Record<string, number>;
    goals: string[];
    mobility_flags: string[];
  };
  latestRoutine: RoutineResponse | null;
  latestMobilityTest: MobilityTest | null;
  mobilityTestHistory: MobilityTest[];
  recentCheckins: { checkin_date: string; soreness: Record<string, number>; notes: string | null }[];
  planAdherence: PlanAdherence | null;
};

export type TrainingPlan = {
  id: string;
  routine_type: string;
  start_date: string;
  end_date: string;
  status: string;
  created_at: string;
};

export type TrainingPlanDay = {
  id: string;
  plan_id: string;
  scheduled_date: string;
  routine_id: string | null;
  session_log_id: string | null;
  status: 'pending' | 'completed';
};

export type DailyCheckin = {
  id: string;
  checkin_date: string;
  soreness: Record<string, number>;
  notes: string | null;
};

export type MobilityAngle = 'front' | 'side' | 'overhead';
export type MobilityTestPose = {
  key: string; label: string; instructions: string;
  angles: { angle: MobilityAngle; cameraSetup: string }[];
};
export type MobilityPhoto = { poseKey: string; angle: MobilityAngle; mediaType: 'image/jpeg' | 'image/png'; data: string };
export type MobilityScores = {
  strength?: number;
  mobility?: number;
  stability?: number;
  flexibility?: number;
  balance?: number;
  movement_control?: number;
  athletic_performance?: number;
};
export type MobilityTest = {
  id: string;
  assessment: string;
  flagged_limitations: string[];
  progress_note: string | null;
  trend: 'improved' | 'same' | 'regressed' | null;
  level_change: 'up' | 'down' | null;
  scores: MobilityScores | null;
  potential: string | null;
  created_at: string;
};
export type MobilityTestSubmitResult = { test: MobilityTest; yogaLevel: YogaLevel | null };
