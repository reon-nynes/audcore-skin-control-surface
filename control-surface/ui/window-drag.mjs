/** Start host movement only from explicit blank surfaces, never controls/gutters. */
export function windowDragHandler(
  adapter,
  selector,
  onError,
  startDrag = () => adapter.window.startDrag(),
) {
  return (event) => {
    if (
      event.button !== 0 ||
      event.defaultPrevented ||
      !(event.target instanceof Element) ||
      !event.target.matches(selector) ||
      event.target.closest(
        "button,input,select,textarea,a,[contenteditable=true],[role=separator]",
      )
    )
      return;
    for (
      let node = event.target;
      node instanceof HTMLElement;
      node = node.parentElement
    ) {
      const rect = node.getBoundingClientRect(),
        style = getComputedStyle(node),
        sx = rect.width / Math.max(1, node.offsetWidth),
        sy = rect.height / Math.max(1, node.offsetHeight),
        scrollbar = getComputedStyle(node, "::-webkit-scrollbar"),
        right =
          (node.scrollHeight > node.clientHeight &&
          /auto|scroll/.test(style.overflowY)
            ? Math.max(
                node.offsetWidth -
                  node.clientWidth -
                  parseFloat(style.borderLeftWidth) -
                  parseFloat(style.borderRightWidth),
                parseFloat(scrollbar.width) || 7,
              )
            : 0) * sx,
        bottom =
          (node.scrollWidth > node.clientWidth &&
          /auto|scroll/.test(style.overflowX)
            ? Math.max(
                node.offsetHeight -
                  node.clientHeight -
                  parseFloat(style.borderTopWidth) -
                  parseFloat(style.borderBottomWidth),
                parseFloat(scrollbar.height) || 7,
              )
            : 0) * sy;
      if (
        event.clientX < rect.left ||
        event.clientX >= rect.right ||
        event.clientY < rect.top ||
        event.clientY >= rect.bottom
      )
        continue;
      if (
        event.clientX >= rect.right - right ||
        event.clientY >= rect.bottom - bottom
      )
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    try {
      Promise.resolve(startDrag(event)).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
}
