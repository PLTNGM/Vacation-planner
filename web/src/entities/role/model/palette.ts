/** Цвет функциональной роли для диаграммы Ганта и палитры выбора. */
export type RoleColorOption = {
  hex: string;
  label: string;
  lightSwatch?: boolean;
};

export const ROLE_COLOR_PALETTE: readonly RoleColorOption[] = [
  { hex: "#FFD000", label: "основной акцент", lightSwatch: true },
  { hex: "#151515", label: "графит" },
  { hex: "#8A8478", label: "тёплый серый" },
  { hex: "#C9A227", label: "тёмное золото" },
  { hex: "#6B6555", label: "тёмный песочный" },
  { hex: "#E7C94A", label: "светлое золото", lightSwatch: true },
  { hex: "#FFE9A8", label: "светлый янтарь", lightSwatch: true },
  { hex: "#D9D5C8", label: "тёплый бежевый", lightSwatch: true },
  { hex: "#F1EEE4", label: "кремовый", lightSwatch: true },
] as const;

export const DEFAULT_ROLE_COLOR = ROLE_COLOR_PALETTE[0].hex;

/** Находит описание цвета из палитры по HEX без учёта регистра. */
export function findRoleColorOption(hex: string): RoleColorOption | undefined {
  const normalized = hex.trim().toUpperCase();
  return ROLE_COLOR_PALETTE.find((item) => item.hex === normalized);
}
