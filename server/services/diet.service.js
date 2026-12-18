const { generateCompletion } = require('./groq.service');

const getMealsFromPlan = (plan) => {
  if (!plan) return [];
  const mealsAndFoods = [];
  const meals = plan.meals || [];
  for (const m of meals) {
    const mealName = m.meal || m.name;
    if (mealName) mealsAndFoods.push(mealName);
    if (m.foods && Array.isArray(m.foods)) {
      for (const f of m.foods) {
        const foodName = typeof f === 'string' ? f : f.name;
        if (foodName) mealsAndFoods.push(foodName);
      }
    }
  }
  const snacks = plan.snacks || [];
  for (const s of snacks) {
    const snackName = typeof s === 'string' ? s : s.name;
    if (snackName) mealsAndFoods.push(snackName);
  }
  return [...new Set(mealsAndFoods)];
};

// Extract JSON block and try to close truncated braces/brackets if cut off
const parseDietJsonSafe = (rawText) => {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty AI response');
  }

  let cleaned = rawText
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  if (firstBrace === -1) {
    throw new Error('No JSON object found in response');
  }
  cleaned = cleaned.slice(firstBrace);

  try {
    return JSON.parse(cleaned);
  } catch {
    // Best-effort repair if output was truncated mid-JSON
    let repaired = cleaned;
    // Trim trailing incomplete key/value or dangling comma
    repaired = repaired.replace(/,\s*"[^"]*"\s*:\s*[^,}\]]*$/s, '');
    repaired = repaired.replace(/,\s*$/s, '');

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
    while (stack.length > 0) {
      repaired += stack.pop();
    }

    return JSON.parse(repaired);
  }
};

const generateDietPlan = async (userData) => {
  const {
    weight = 70,
    goal = 'maintain',
    dietaryPreference = 'balanced',
    activityLevel = 'moderate',
    allergies = '',
    mealsPerDay = 3,
    seed,
    previousPlan,
  } = userData;

  const prevMeals = getMealsFromPlan(previousPlan);
  const previousPlanInstruction =
    prevMeals.length > 0
      ? `\n- Avoid repeating these meals/foods: ${prevMeals.slice(0, 12).join(', ')}.`
      : '';

  const systemPrompt = `You are a certified nutritionist. Return ONLY valid compact JSON (no markdown, no code fences, no extra text). Keep descriptions short so the JSON never gets cut off.`;

  const userPrompt = `Create a daily diet plan:
- Weight: ${weight} kg, Goal: ${goal}, Activity: ${activityLevel}, Diet: ${dietaryPreference}, Meals/day: ${mealsPerDay}
- Allergies: ${allergies || 'none'}, Seed: ${seed || 'none'}${previousPlanInstruction}

JSON structure:
{
  "planName": "string",
  "dailyCalories": number,
  "macros": { "protein": "string", "carbs": "string", "fat": "string" },
  "meals": [
    {
      "meal": "Breakfast|Lunch|Dinner",
      "time": "string",
      "foods": [{ "name": "string", "portion": "string", "calories": number, "protein": "string", "carbs": "string", "fat": "string" }],
      "totalCalories": number
    }
  ],
  "snacks": [{ "name": "string", "portion": "string", "calories": number }],
  "hydration": "string",
  "tips": ["string"]
}`;

  const response = await generateCompletion(systemPrompt, userPrompt, {
    temperature: 0.5,
    max_tokens: 8192,
  });

  try {
    return parseDietJsonSafe(response);
  } catch (parseError) {
    console.error('Failed to parse diet plan JSON:', parseError.message);
    console.error('Raw response length:', response ? response.length : 0);
    console.error('Raw response tail:', response ? response.slice(-400) : '');
    throw new Error('Failed to parse AI diet response. Please try again.');
  }
};

module.exports = { generateDietPlan };
