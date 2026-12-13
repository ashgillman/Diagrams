export const headingFont = "+mj-lt";
export const bodyFont = "+mn-lt";
export const foreground = "tx1";

export function useOfficeTheme(presentation) {
  presentation.theme.defaultFont = "Aptos";
  presentation.theme.fontScheme.majorFont.latinTypeface = "Aptos Display";
}

export const officeFontPolicy = {
  basis: "user_request",
  families: ["Aptos", "Aptos Display"],
  requestQuote: "Use PowerPoint's Office defaults for standalone decks, with Aptos Display headings, Aptos body text, and a background inherited from the slide master.",
};
