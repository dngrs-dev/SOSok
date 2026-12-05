import en from "./i18n/en.json";
import pl from "./i18n/pl.json";

export type StaffLanguage = "pl" | "en";

export const staffMessages: Record<StaffLanguage, typeof pl> = { pl, en };
