// The info panel becomes a bottom sheet on narrow screens (layout.css). While the sheet
// is closed its content sits off screen, so it is made inert: Tab and screen readers skip
// it until the sheet opens. Escape closes the sheet and puts focus back on its handle.
// Keep SHEET_QUERY in step with the max-width media queries in layout.css and components.css.
export const SHEET_QUERY = "(max-width: 760px)";

// Content is hidden only when the panel is a sheet and the sheet is closed.
export const contentIsInert = ({ isSheet, open }) => isSheet && !open;

// How much of the bottom of the screen the sheet covers once it has slid into place:
// all of it when open, only the handle when closed, nothing when it is a side panel.
export const coveredHeight = ({ isSheet, open, sheetHeight, peekHeight }) => {
  if (!isSheet) return 0;
  return open ? sheetHeight : peekHeight;
};

// onCover(px) is called whenever that covered height changes (opening, closing, the sheet's
// content growing, turning the phone), so the stage can frame the violin above the sheet.
export function createBottomSheet({ sheet, handle, content, media, labels, onCover = () => {} }) {
  const life = new AbortController();
  const { signal } = life;
  let open = sheet.dataset.open === "true";
  let text = labels;
  let covered = null;

  // offsetHeight ignores the slide transform, so this is where the sheet ends up, not where it is now.
  const reportCover = () => {
    const next = coveredHeight({
      isSheet: media.matches,
      open,
      sheetHeight: sheet.offsetHeight ?? 0,
      peekHeight: handle.offsetHeight ?? 0,
    });
    if (next === covered) return;
    covered = next;
    onCover(next);
  };

  const sync = () => {
    sheet.dataset.open = String(open);
    handle.setAttribute("aria-expanded", String(open));
    handle.textContent = open ? text.close : text.open;
    const inert = contentIsInert({ isSheet: media.matches, open });
    content.forEach((element) => { element.inert = inert; });
    reportCover();
  };

  const setOpen = (next) => {
    open = Boolean(next);
    sync();
  };

  handle.addEventListener("click", () => setOpen(!open), { signal });
  sheet.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !open || !media.matches) return;
    event.preventDefault();
    setOpen(false);
    handle.focus();
  }, { signal });
  // Turning a phone or resizing the window can switch between sheet and side panel.
  media.addEventListener("change", sync, { signal });
  // The sheet grows when a part's texts arrive, and its 60dvh limit changes with the screen.
  const resizes = typeof ResizeObserver === "function" ? new ResizeObserver(reportCover) : null;
  resizes?.observe(sheet);
  sync();

  return {
    setOpen,
    isOpen: () => open,
    setLabels(next) {
      text = next;
      sync();
    },
    dispose: () => {
      life.abort();
      resizes?.disconnect();
    },
  };
}
