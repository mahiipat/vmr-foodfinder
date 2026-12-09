// Allergens commonly used in a cuisine, matched against Google's restaurant type
// (e.g. "Thai Restaurant"). This is a fixed table, not AI, and it is only ever a WARNING:
// it can tell a group "peanuts are common in Thai cooking, ask staff", never "this place is safe".
// Based on FARE's dining-out guidance (Asian and African cuisines, bakeries and ice cream shops are
// high-risk for peanut/tree nut; seafood restaurants for fish/shellfish) plus common core ingredients
// (soy sauce, sesame oil, fish sauce, tahini, ghee, cheese, wheat breads and noodles).
// https://www.foodallergy.org/living-food-allergies/information-you-need/dining-out
import type { Allergen } from "./dietary";

type CuisineRule = { label: string; match: RegExp; allergens: Allergen[] };

const RULES: CuisineRule[] = [
    { label: "Thai", match: /\bthai\b/, allergens: ["peanut", "tree_nut", "fish", "shellfish", "soy"] },
    { label: "Vietnamese", match: /vietnamese|\bpho\b/, allergens: ["peanut", "fish", "shellfish", "soy"] },
    { label: "Indonesian/Malaysian", match: /indonesian|malaysian|singaporean/, allergens: ["peanut", "tree_nut", "shellfish", "soy"] },
    { label: "Chinese", match: /chinese|dim sum|szechuan|sichuan|cantonese|dumpling/, allergens: ["peanut", "soy", "wheat", "sesame", "shellfish", "egg"] },
    { label: "Korean", match: /korean/, allergens: ["soy", "sesame", "wheat", "fish"] },
    { label: "Japanese", match: /japanese|sushi|ramen|izakaya/, allergens: ["fish", "shellfish", "soy", "sesame", "wheat", "egg"] },
    { label: "Asian", match: /\basian\b|pan-asian|fusion/, allergens: ["peanut", "tree_nut", "soy", "sesame", "shellfish"] },
    { label: "Indian", match: /indian|pakistani|nepal|bangladeshi|sri lankan/, allergens: ["milk", "tree_nut", "peanut", "wheat"] },
    { label: "African", match: /african|ethiopian|nigerian|senegalese|ghanaian/, allergens: ["peanut", "milk", "wheat"] },
    { label: "Middle Eastern", match: /middle eastern|mediterranean|lebanese|greek|turkish|persian|israeli|falafel|afghan/, allergens: ["sesame", "tree_nut", "milk", "wheat"] },
    { label: "Seafood", match: /seafood|cajun|oyster|fish/, allergens: ["fish", "shellfish"] },
    { label: "Caribbean", match: /caribbean|jamaican|cuban|puerto rican/, allergens: ["fish", "shellfish", "wheat"] },
    { label: "Mexican", match: /mexican|tex-mex|taco|burrito|latin/, allergens: ["milk", "wheat"] },
    { label: "Italian", match: /italian|pizza|pasta/, allergens: ["milk", "wheat", "egg", "tree_nut"] },
    { label: "Bakery/dessert", match: /bakery|dessert|ice cream|donut|doughnut|pastry|cafe|coffee|creperie/, allergens: ["milk", "egg", "wheat", "peanut", "tree_nut"] },
    { label: "Breakfast", match: /breakfast|brunch|diner|pancake|waffle/, allergens: ["milk", "egg", "wheat"] },
    { label: "Sandwiches/burgers", match: /sandwich|deli|hamburger|burger|sub shop|bagel/, allergens: ["wheat", "milk", "egg", "sesame"] },
];

export type CuisineWarning = { cuisine: string; allergens: Allergen[] };

// Only returns allergens someone in the group actually has.
export function cuisineWarning(cuisine: string | undefined, groupAllergies: Allergen[]): CuisineWarning | null {
    if (!cuisine || groupAllergies.length === 0) return null;
    const text = cuisine.toLowerCase();
    const rule = RULES.find((candidate) => candidate.match.test(text));
    if (!rule) return null;
    const allergens = rule.allergens.filter((allergen) => groupAllergies.includes(allergen));
    return allergens.length ? { cuisine: rule.label, allergens } : null;
}
