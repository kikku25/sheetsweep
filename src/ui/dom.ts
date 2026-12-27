export type DomChild = Node | string | number | false | null | undefined;

export interface ElementProps {
  readonly className?: string;
  readonly id?: string;
  readonly title?: string;
  readonly type?: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly accept?: string;
  readonly tabIndex?: number;
  readonly role?: string;
  readonly htmlFor?: string;
  readonly name?: string;
  readonly attrs?: Readonly<Record<string, string | number | boolean>>;
  readonly dataset?: Readonly<Record<string, string>>;
  readonly on?: Readonly<Record<string, EventListener>>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElementProps,
  children?: readonly DomChild[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (props) {
    if (props.className !== undefined) node.className = props.className;
    if (props.id !== undefined) node.id = props.id;
    if (props.title !== undefined) node.title = props.title;
    if (props.tabIndex !== undefined) node.tabIndex = props.tabIndex;
    if (props.role !== undefined) node.setAttribute('role', props.role);

    if (props.type !== undefined) node.setAttribute('type', props.type);
    if (props.value !== undefined && 'value' in node) {
      (node as HTMLInputElement | HTMLSelectElement).value = props.value;
    }
    if (props.placeholder !== undefined && 'placeholder' in node) {
      (node as HTMLInputElement).placeholder = props.placeholder;
    }
    if (props.checked !== undefined && 'checked' in node) {
      (node as HTMLInputElement).checked = props.checked;
    }
    if (props.disabled !== undefined && 'disabled' in node) {
      (node as HTMLButtonElement | HTMLInputElement | HTMLSelectElement).disabled =
        props.disabled;
    }
    if (props.accept !== undefined && 'accept' in node) {
      (node as HTMLInputElement).accept = props.accept;
    }
    if (props.htmlFor !== undefined && 'htmlFor' in node) {
      (node as HTMLLabelElement).htmlFor = props.htmlFor;
    }
    if (props.name !== undefined && 'name' in node) {
      (node as HTMLInputElement | HTMLSelectElement).name = props.name;
    }

    if (props.attrs) {
      for (const [key, val] of Object.entries(props.attrs)) {
        node.setAttribute(key, String(val));
      }
    }
    if (props.dataset) {
      for (const [key, val] of Object.entries(props.dataset)) {
        node.dataset[key] = val;
      }
    }
    if (props.on) {
      for (const [event, handler] of Object.entries(props.on)) {
        node.addEventListener(event, handler);
      }
    }
  }

  if (children) {
    appendChildren(node, children);
  }

  return node;
}

export function appendChildren(parent: Node, children: readonly DomChild[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
    } else {
      parent.appendChild(child);
    }
  }
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Readonly<Record<string, string | number>>,
  children?: readonly SVGElement[],
): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      node.setAttribute(key, String(val));
    }
  }
  if (children) {
    for (const child of children) {
      node.appendChild(child);
    }
  }
  return node;
}
