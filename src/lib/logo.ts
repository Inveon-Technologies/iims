/** Where the logo is, or null without one. The version in the address lets browsers keep the picture. */
export const logoPath = ({ id, logoAt }: { id: string; logoAt: Date | null }) =>
  logoAt && `/api/logo/${id}?v=${Math.floor(logoAt.getTime() / 1000)}`;

export const MAX_LOGO_BYTES = 300_000;
