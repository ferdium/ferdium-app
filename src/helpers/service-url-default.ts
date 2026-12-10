import type { IRecipe } from '../models/Recipe';

export const getCustomUrlDefault = (
  recipe: Pick<IRecipe, 'hasTeamId' | 'serviceURL'>,
  customUrl?: string,
): string => {
  if (customUrl) {
    return customUrl;
  }

  // A team URL template is not a custom server address.
  if (recipe.hasTeamId && recipe.serviceURL.includes('{teamId}')) {
    return '';
  }

  return recipe.serviceURL;
};
