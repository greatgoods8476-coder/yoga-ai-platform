import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, ApiError, ScreeningAnswers, ScreeningQuestion } from '../api/client';
import { theme } from '../theme';

// Friendlier display text for option values whose raw key reads awkwardly even after a plain
// underscore-to-space swap (e.g. "feet_roll_inward_overpronation") -- anything not listed here
// just falls back to that swap, which is fine for most options (`sometimes`, `often`, `yes_knee`).
const LABELS: Record<string, string> = {
  none_of_these: 'None of these',
  not_sure: 'Not sure',
  ankle_sprain: 'Ankle sprain',
  knee_injury: 'Knee injury',
  hamstring_strain: 'Hamstring strain',
  hip_or_groin_strain: 'Hip or groin strain',
  low_back_injury: 'Low back injury',
  foot_injury_or_stress_fracture: 'Foot injury / stress fracture',
  yes_knee: 'Yes — my knee',
  yes_ankle: 'Yes — my ankle',
  yes_hip: 'Yes — my hip',
  big_toe: 'My big toe',
  middle_of_foot: 'The middle of my foot',
  outside_edge_of_foot: 'The outside edge of my foot',
  flat_feet: 'Flat feet',
  high_arches: 'High arches',
  feet_roll_inward_overpronation: 'Feet roll inward (overpronation)',
  history_of_strain: 'History of a strain',
  feels_tight_when_sprinting: 'Feels tight when sprinting',
  '0_1': '0–1 days',
  '2_3': '2–3 days',
  '4_5': '4–5 days',
  '6_7': '6–7 days',
  increased_a_lot: 'Increased a lot',
  increased_a_little: 'Increased a little',
  stayed_the_same: 'Stayed the same',
  decreased: 'Decreased',
  // scale_group area labels (current_pain) -- the plain underscore-to-space fallback reads as
  // "Feet Ankles"/"Hips Groin", which is grammatically off; these read naturally instead.
  feet_ankles: 'Feet & Ankles',
  hips_groin: 'Hips & Groin',
};

function optionLabel(opt: string): string {
  return LABELS[opt] || opt.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

function areaLabel(area: string): string {
  return LABELS[area] || area.replace(/_/g, ' ');
}

export default function PreMobilityScreeningScreen({
  token, onDone, onSkip,
}: {
  token: string;
  // Fired once the screening is submitted (or the athlete has stepped past every question).
  onDone: () => void;
  // The screening is valuable context, not a gate -- an athlete who just wants to get to the
  // mobility test can bail out entirely, same spirit as every individual question already being
  // skippable server-side.
  onSkip: () => void;
}) {
  const [questions, setQuestions] = useState<ScreeningQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<ScreeningAnswers>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [scaleValues, setScaleValues] = useState<Record<string, number>>({});
  const [textValue, setTextValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.screeningQuestions(token)
      .then((r) => setQuestions(r.questions))
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Could not load the screening.'));
  }, []);

  const question = questions?.[index];

  function resetInputs() {
    setSelected([]);
    setScaleValues({});
    setTextValue('');
  }

  async function finish(finalAnswers: ScreeningAnswers) {
    setSubmitting(true);
    setError(null);
    try {
      await api.submitScreening(token, finalAnswers);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong submitting — please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function advance(value: unknown) {
    if (!questions || !question) return;
    const next = value === undefined ? answers : { ...answers, [question.key]: value };
    setAnswers(next);
    resetInputs();
    if (index + 1 >= questions.length) {
      finish(next);
    } else {
      setIndex(index + 1);
    }
  }

  if (loadError) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{loadError}</Text>
        <Pressable style={styles.retryButton} onPress={onSkip}>
          <Text style={styles.retryButtonText}>Skip to the mobility test</Text>
        </Pressable>
      </View>
    );
  }

  if (!questions || !question) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={theme.colors.primary} />
      </View>
    );
  }

  const progressPct = (index / questions.length) * 100;
  const isLast = index + 1 >= questions.length;

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>
        <View style={styles.headerRow}>
          <Text style={styles.progressLabel}>Question {index + 1} of {questions.length}</Text>
          <Pressable onPress={onSkip} hitSlop={8}>
            <Text style={styles.exitLink}>Skip screening</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.prompt}>{question.prompt}</Text>

      {question.type === 'single_select' && (
        <>
          <View style={styles.optionsColumn}>
            {(question.options || []).map((opt) => (
              <Pressable key={opt} style={styles.option} onPress={() => advance(opt)} disabled={submitting}>
                <Text style={styles.optionText}>{optionLabel(opt)}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.skipQuestionLink} onPress={() => advance(undefined)} disabled={submitting} hitSlop={8}>
            <Text style={styles.skipQuestionText}>Skip this question</Text>
          </Pressable>
        </>
      )}

      {question.type === 'multi_select' && (
        <>
          <View style={styles.optionsColumn}>
            {(question.options || []).map((opt) => {
              const isSelected = selected.includes(opt);
              return (
                <Pressable
                  key={opt}
                  style={[styles.option, isSelected && styles.optionSelected]}
                  onPress={() => setSelected((prev) => (prev.includes(opt) ? prev.filter((o) => o !== opt) : [...prev, opt]))}
                  disabled={submitting}
                >
                  <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>{optionLabel(opt)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable style={styles.button} disabled={submitting} onPress={() => advance(selected)}>
            {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{isLast ? 'Finish' : 'Next'}</Text>}
          </Pressable>
        </>
      )}

      {question.type === 'scale_group' && (
        <>
          {(question.groups || []).map((area) => (
            <View key={area} style={styles.scaleGroupRow}>
              <Text style={styles.scaleGroupLabel}>{areaLabel(area)}</Text>
              <View style={styles.optionsRow}>
                {Array.from({ length: (question.max ?? 5) - (question.min ?? 0) + 1 }, (_, i) => (question.min ?? 0) + i).map((n) => {
                  const isSelected = scaleValues[area] === n;
                  return (
                    <Pressable
                      key={n}
                      style={[styles.scaleChip, isSelected && styles.optionSelected]}
                      onPress={() => setScaleValues((prev) => ({ ...prev, [area]: n }))}
                      disabled={submitting}
                    >
                      <Text style={[styles.scaleChipText, isSelected && styles.optionTextSelected]}>{n}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          <Text style={styles.scaleHint}>0 = none, {question.max ?? 5} = severe</Text>
          <Pressable style={styles.button} disabled={submitting} onPress={() => advance(scaleValues)}>
            {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{isLast ? 'Finish' : 'Next'}</Text>}
          </Pressable>
        </>
      )}

      {question.type === 'free_response' && (
        <>
          <TextInput
            style={styles.input}
            value={textValue}
            onChangeText={setTextValue}
            placeholder="Type your answer, or leave blank to skip..."
            placeholderTextColor={theme.colors.textMuted}
            multiline
          />
          <Pressable style={styles.button} disabled={submitting} onPress={() => advance(textValue.trim())}>
            {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{isLast ? 'Finish' : 'Next'}</Text>}
          </Pressable>
        </>
      )}

      {error && <Text style={styles.errorText}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: theme.colors.background, padding: theme.spacing(3), justifyContent: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.background, padding: theme.spacing(3), gap: theme.spacing(2) },
  header: { marginBottom: theme.spacing(3) },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: theme.colors.border, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: theme.colors.primary },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: theme.spacing(0.75) },
  progressLabel: { color: theme.colors.textMuted, fontSize: 12 },
  exitLink: { color: theme.colors.textMuted, fontSize: 12, textDecorationLine: 'underline' },
  skipQuestionLink: { alignItems: 'center', marginTop: theme.spacing(1), padding: theme.spacing(1) },
  skipQuestionText: { color: theme.colors.textMuted, fontSize: 13, textDecorationLine: 'underline' },
  prompt: { fontSize: 20, fontWeight: '600', color: theme.colors.text, marginBottom: theme.spacing(3), lineHeight: 27 },
  optionsColumn: { gap: theme.spacing(1), marginBottom: theme.spacing(2) },
  optionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing(1) },
  option: {
    borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius,
    padding: theme.spacing(1.5), backgroundColor: theme.colors.surface,
  },
  optionSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  optionText: { color: theme.colors.text, fontSize: 15 },
  optionTextSelected: { color: '#fff' },
  scaleGroupRow: { marginBottom: theme.spacing(2.5) },
  scaleGroupLabel: { color: theme.colors.text, fontSize: 15, fontWeight: '600', marginBottom: theme.spacing(1), textTransform: 'capitalize' },
  scaleChip: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: theme.colors.border,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface,
  },
  scaleChipText: { color: theme.colors.text, fontWeight: '600' },
  scaleHint: { color: theme.colors.textMuted, fontSize: 12, marginBottom: theme.spacing(2) },
  input: {
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border,
    borderRadius: theme.radius, padding: theme.spacing(2), fontSize: 16, marginBottom: theme.spacing(2),
    minHeight: 100, textAlignVertical: 'top',
  },
  button: { backgroundColor: theme.colors.primary, borderRadius: theme.radius, padding: theme.spacing(2), alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  errorText: { color: theme.colors.danger, fontSize: 13, marginTop: theme.spacing(1.5), textAlign: 'center' },
  retryButton: { backgroundColor: theme.colors.primary, borderRadius: theme.radius, paddingVertical: theme.spacing(1.5), paddingHorizontal: theme.spacing(3) },
  retryButtonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
