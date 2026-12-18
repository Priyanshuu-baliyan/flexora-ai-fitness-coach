const { generateCompletion } = require('./groq.service');

// Focus area to muscle group mapping for explicit prompting
const FOCUS_AREA_DESCRIPTIONS = {
  fullBody: 'Full Body (all major muscle groups: chest, back, shoulders, arms, legs, core equally distributed)',
  upperBody: 'Upper Body ONLY (chest, back, shoulders, biceps, triceps — NO leg exercises at all)',
  lowerBody: 'Lower Body ONLY (quadriceps, hamstrings, glutes, calves, hip flexors — NO upper body exercises at all)',
  push: 'Push muscles ONLY (chest, front deltoids, triceps — bench press, overhead press, dips, push-ups, flies)',
  pull: 'Pull muscles ONLY (back, rear deltoids, biceps — pull-ups, rows, lat pulldowns, face pulls, curls)',
  cardio: 'Cardio and conditioning ONLY (running, cycling, jump rope, HIIT circuits, burpees, mountain climbers — NO weightlifting)',
};

// Helper to extract unique exercises from a previous workout plan
const getExercisesFromPlan = (plan) => {
  if (!plan) return [];
  const exercises = [];
  const workouts = plan.workouts || plan.weeklyPlan || [];
  for (const day of workouts) {
    if (Array.isArray(day.exercises)) {
      for (const ex of day.exercises) {
        if (ex && ex.name) {
          exercises.push(ex.name);
        }
      }
    }
  }
  return [...new Set(exercises)];
};

// Extract JSON object and best-effort repair truncated/fenced AI output
const parseWorkoutJsonSafe = (rawText) => {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty AI workout response');
  }

  let cleaned = rawText
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  if (firstBrace === -1) {
    throw new Error('No JSON object found in workout response');
  }
  cleaned = cleaned.slice(firstBrace);

  try {
    return JSON.parse(cleaned);
  } catch {
    let repaired = cleaned
      .replace(/,\s*"[^"]*"\s*:\s*[^,}\]]*$/, '')
      .replace(/,\s*$/, '');

    const stack = [];
    let inString = false;
    let escaped = false;

    for (let i = 0; i < repaired.length; i++) {
      const ch = repaired[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') stack.push('}');
        else if (ch === '[') stack.push(']');
        else if (ch === '}' || ch === ']') {
          if (stack.length && stack[stack.length - 1] === ch) stack.pop();
        }
      }
    }

    if (inString) repaired += '"';
    while (stack.length > 0) repaired += stack.pop();

    return JSON.parse(repaired);
  }
};

/**
 * Generate a structured workout plan using AI.
 * @param {object} userData - User fitness data.
 * @returns {object} Parsed workout plan.
 */
const generateWorkoutPlan = async (userData) => {
  const {
    age = 25,
    weight = 70,
    height = 170,
    goal = 'maintain',
    experienceLevel = 'intermediate',
    availableDays = 4,
    focusArea = 'fullBody',
    seed,
    previousPlan,
  } = userData;

  const focusDescription = FOCUS_AREA_DESCRIPTIONS[focusArea] || FOCUS_AREA_DESCRIPTIONS.fullBody;

  const prevExercises = getExercisesFromPlan(previousPlan);
  const previousPlanInstruction =
    prevExercises.length > 0
      ? `\n- Do not repeat these exercises from the previous plan: ${prevExercises.slice(0, 25).join(', ')}.`
      : '';

  const systemPrompt = `You are a certified fitness coach.

Generate a UNIQUE workout plan.

User Profile:
- Age: ${age}, Weight: ${weight} kg, Height: ${height} cm, Goal: ${goal}
- Experience Level: ${experienceLevel}
- Focus Area: ${focusDescription}
- Available Days: ${availableDays}

Random Seed: ${seed || 'none'}

Rules:
- Return ONLY valid JSON. Do NOT include markdown formatting, code fences, or extra text.
- Strictly match the focus area; never mix other muscle groups unless Full Body.
- Vary workout structure, exercise order, sets, reps, and rest times across generations.
- Include 5-6 exercises per day appropriate for the experience level.
- Keep notes, warmup, cooldown, and tips to 1 concise sentence (max ~15-20 words each) with practical form cues and no fluff.${previousPlanInstruction}`;

  const userPrompt = `Create a personalized ${availableDays}-day workout plan using ONLY this exact JSON structure:
{
  "planName": "string - name of the plan",
  "description": "string - brief overview mentioning ${focusArea} focus",
  "durationWeeks": number,
  "daysPerWeek": ${availableDays},
  "workouts": [
    {
      "day": "Day 1",
      "focus": "string - specific muscle group focus matching ${focusArea}",
      "exercises": [
        {
          "name": "string - exercise name",
          "sets": number,
          "reps": "string - e.g. 8-12 or 30 seconds",
          "restSeconds": number,
          "notes": "1 concise sentence (~15-20 words) with form cue and tempo"
        }
      ],
      "warmup": "1 concise sentence (~15-20 words) with dynamic prep",
      "cooldown": "1 concise sentence (~15-20 words) with recovery stretches",
      "estimatedDurationMinutes": number
    }
  ],
  "tips": ["1 concise sentence (~15-20 words) specific to ${focusArea} training"]
}`;

  let lastResponse = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    lastResponse = await generateCompletion(systemPrompt, userPrompt, {
      temperature: attempt === 1 ? 0.7 : 0.45,
      max_tokens: 8192,
    });

    try {
      const plan = parseWorkoutJsonSafe(lastResponse);
      if (Array.isArray(plan.workouts) && plan.workouts.length > 0) {
        return plan;
      }
      throw new Error('Missing workouts array');
    } catch (parseError) {
      console.error(`Workout JSON parse attempt ${attempt} failed:`, parseError.message);
      if (attempt === 2) {
        console.error('Raw response tail:', lastResponse ? lastResponse.slice(-400) : '');
        throw new Error('Failed to parse AI workout response. Please try again.');
      }
    }
  }
};

module.exports = { generateWorkoutPlan };
