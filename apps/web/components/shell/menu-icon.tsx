/**
 * Three bars of different lengths that fold into a cross. Opening slides the outer bars to the
 * middle and then turns them; closing turns them back first. The look lives in `.menu-icon`
 * (globals.css). Decorative: the button around it carries the name.
 */
export function MenuIcon({ open }: { open: boolean }) {
  return (
    <span aria-hidden className="menu-icon" data-open={open}>
      <span className="menu-bar menu-bar-1">
        <i />
      </span>
      <span className="menu-bar menu-bar-2">
        <i />
      </span>
      <span className="menu-bar menu-bar-3">
        <i />
      </span>
    </span>
  );
}
