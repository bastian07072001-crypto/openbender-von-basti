/** Symbol aus dem Satz in index.html (<symbol id="ic-…">) als HTML */
export const symbol = (name) => `<svg class="ic" aria-hidden="true"><use href="#ic-${name}"/></svg>`;
