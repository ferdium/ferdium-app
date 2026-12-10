import { getCustomUrlDefault } from '../../src/helpers/service-url-default';

const teamRecipe = {
  hasTeamId: true,
  serviceURL: 'https://{teamId}.example.com',
};
const customUrl = 'https://app.example.com/client/TSYNTHETIC';

describe('getCustomUrlDefault', () => {
  it('leaves the custom server empty for a new team-only service', () => {
    expect(getCustomUrlDefault(teamRecipe)).toBe('');
  });

  it('keeps an existing team-only service custom server empty', () => {
    expect(getCustomUrlDefault(teamRecipe, '')).toBe('');
  });

  it('preserves an explicit custom URL instead of the team template', () => {
    expect(getCustomUrlDefault(teamRecipe, customUrl)).toBe(customUrl);
  });

  it('keeps a cleared custom URL empty when the team service is reopened', () => {
    expect(getCustomUrlDefault(teamRecipe, customUrl)).toBe(customUrl);

    const clearedCustomUrl = '';
    const savedCustomUrl = getCustomUrlDefault(teamRecipe, clearedCustomUrl);
    expect(savedCustomUrl).toBe('');
    expect(getCustomUrlDefault(teamRecipe, savedCustomUrl)).toBe('');
  });

  it.each([undefined, ''])(
    'preserves a custom-only recipe default when customUrl is %p',
    storedCustomUrl => {
      const recipe = {
        hasTeamId: false,
        serviceURL: 'https://custom.example.com',
      };
      expect(getCustomUrlDefault(recipe, storedCustomUrl)).toBe(
        recipe.serviceURL,
      );
    },
  );

  it.each([undefined, ''])(
    'preserves a non-templated team recipe default when customUrl is %p',
    storedCustomUrl => {
      const recipe = {
        hasTeamId: true,
        serviceURL: 'https://hosted.example.com',
      };
      expect(getCustomUrlDefault(recipe, storedCustomUrl)).toBe(
        recipe.serviceURL,
      );
    },
  );

  it('requires the team capability before suppressing a template default', () => {
    const recipe = { ...teamRecipe, hasTeamId: false };
    expect(getCustomUrlDefault(recipe)).toBe(recipe.serviceURL);
  });

  it('recognizes the literal team placeholder in a URL path', () => {
    const recipe = {
      hasTeamId: true,
      serviceURL: 'https://hosted.example.com/{teamId}',
    };
    expect(getCustomUrlDefault(recipe)).toBe('');
  });

  it.each([false, true])(
    'preserves explicit custom URLs with hasTeamId=%p',
    hasTeamId => {
      const recipe = { hasTeamId, serviceURL: 'https://hosted.example.com' };
      expect(getCustomUrlDefault(recipe, customUrl)).toBe(customUrl);
    },
  );
});
