// STEP 3.3: fake recipe details, keyed by recipe id.
// In Step 5 the model will generate these instead.

export type RecipeDetail = {
  id: string;
  title: string;
  servings: number;
  ingredients: string[];
  steps: string[];
};

const recipes = new Map<string, RecipeDetail>([
  [
    "chicken-curry",
    {
      id: "chicken-curry",
      title: "Chicken Curry",
      servings: 2,
      ingredients: [
        "500 g chicken thighs, cut into pieces",
        "2 onions, finely chopped",
        "2 tomatoes, chopped",
        "3 cloves garlic, minced",
        "1 tbsp ginger, grated",
        "2 tsp curry powder",
        "200 ml coconut milk",
        "Salt and oil",
      ],
      steps: [
        "Heat oil in a pan and fry the onions until golden.",
        "Add garlic, ginger and curry powder; cook for 1 minute.",
        "Add the chicken and brown it on all sides.",
        "Stir in the tomatoes and cook until they break down.",
        "Pour in the coconut milk and simmer for 15 minutes.",
        "Season with salt and serve with rice.",
      ],
    },
  ],
]);

// `id` is `unknown` on purpose: it comes from the action's `context`, which
// the browser sent. Anything that isn't a known string id → undefined.
export function findRecipe(id: unknown): RecipeDetail | undefined {
  return typeof id === "string" ? recipes.get(id) : undefined;
}
