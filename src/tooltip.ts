// One shared tooltip for every [data-tip] element. Shows on hover and on keyboard focus.
let timer: number | undefined;
let current: HTMLElement | null = null;

export function initTooltips(): void {
  const tip = document.getElementById("tooltip")!;

  const hide = () => {
    window.clearTimeout(timer);
    current = null;
    tip.hidden = true;
  };

  const show = (el: HTMLElement) => {
    tip.textContent = el.dataset.tip ?? "";
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const margin = 10;
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - t.width - margin));
    let top = r.top - t.height - 10;
    if (top < margin) top = r.bottom + 10; // not enough room above
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  const enter = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (!el || el === current) return;
    hide();
    current = el;
    timer = window.setTimeout(() => current === el && el.isConnected && show(el), e.type === "focusin" ? 0 : 320);
  };

  document.addEventListener("mouseover", enter);
  document.addEventListener("focusin", enter);
  document.addEventListener("mouseout", (e) => {
    if (!(e.relatedTarget instanceof Node) || !current?.contains(e.relatedTarget)) hide();
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide);
  document.addEventListener("scroll", hide, true);
  // The UI redraws itself; make sure a tooltip never outlives its element.
  new MutationObserver(() => current && !current.isConnected && hide()).observe(document.getElementById("app")!, { childList: true, subtree: true });
}
