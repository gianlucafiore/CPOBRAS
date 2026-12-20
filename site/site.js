const header = document.querySelector(".top");
const menu = document.querySelector("#menu");
const menuToggle = document.querySelector("#menu-toggle");
function toggleMenu(open) {
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.querySelector("use").setAttribute("href", open ? "./icons.svg#close" : "./icons.svg#menu");
}
menuToggle.hidden = false;
header.classList.add("enhanced");
menuToggle.addEventListener("click", event => {
  toggleMenu(!menu.classList.contains("open"));
  if (event.detail === 0 && menu.classList.contains("open")) menu.querySelector("a").focus();
});
document.addEventListener("click", event => {
  if (menu.classList.contains("open") && !menuToggle.contains(event.target)) toggleMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.classList.contains("open")) {
    toggleMenu(false);
    menuToggle.focus();
  }
});
header.addEventListener("focusout", event => {
  if (!header.contains(event.relatedTarget)) toggleMenu(false);
});

// Without JavaScript the six full-size image links remain a normal gallery.
const gallery = document.querySelector(".gallery-switch");
const slides = [...document.querySelectorAll(".gallery figure")];
const viewer = document.querySelector("#viewer");
const zoom = viewer.querySelector(".zoom");
viewer.addEventListener("click", event => {
  if (event.target === viewer) viewer.close();
});
zoom.addEventListener("click", () => zoom.classList.toggle("actual-size"));

function showSlide(index) {
  slides.forEach((slide, i) => {
    slide.hidden = i !== index;
    gallery.children[i].setAttribute("aria-pressed", String(i === index));
  });
}
slides.forEach((slide, i) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = slide.querySelector("strong").textContent;
  button.addEventListener("click", () => showSlide(i));
  gallery.append(button);
  const link = slide.querySelector("a");
  link.insertAdjacentHTML("beforeend", '<svg aria-hidden="true"><use href="./icons.svg#expand"/></svg>');
  link.addEventListener("click", event => {
    if (!viewer.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const image = slide.querySelector("img").cloneNode();
    image.loading = "eager";
    viewer.querySelector("strong").textContent = button.textContent;
    zoom.classList.remove("actual-size");
    zoom.replaceChildren(image);
    viewer.showModal();
  });
});
showSlide(0);
gallery.hidden = false;

// Positions are on the drawing's 900 x 600 plane. Consumption is per m².
const examples = [
  {
    trade: "Albañilería", item: "Muro de ladrillo", area: 48, icon: "bricks",
    supplies: [["Ladrillo hueco", 15, "u"], ["Cemento", 5, "kg"]],
    pins: [[350, 242], [481, 390], [585, 483]],
  },
  {
    trade: "Estructura", item: "Losa de hormigón", area: 36, icon: "layers",
    supplies: [["Hormigón", 0.12, "m³"], ["Acero", 9, "kg"]],
    pins: [[286, 206], [547, 341], [426, 380]],
  },
  {
    trade: "Revestimientos", item: "Piso cerámico", area: 12, icon: "draft",
    supplies: [["Cerámicos", 1.1, "m²"], ["Adhesivo", 4, "kg"]],
    pins: [[291, 332], [503, 474], [515, 521]],
  },
];

function animateBudget() {
  const hero = document.querySelector(".hero");
  const drawing = hero.querySelector(".drawing");
  const notes = [...hero.querySelectorAll(".note")];
  const leaders = [...drawing.querySelectorAll("g")];
  const rows = [...hero.querySelectorAll("dl > div")];
  const surface = hero.querySelector("#surface");
  const selectors = [...hero.querySelectorAll(".examples button")];
  const toggle = hero.querySelector("#motion-toggle");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const amounts = [0, 2].map(digits => new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }));
  const cycle = 8000;
  const lineStarts = ["M186 102V156", "M764 267H599", "M285 518H413"];
  let active = 0;
  let paused = reduce.matches;
  let inView = false;
  let started = false;
  let elapsed = 0;
  let previous = null;
  let frame;
  let animations = [];
  let lastArea;

  function quantities(area) {
    if (lastArea === area) return;
    lastArea = area;
    surface.textContent = area + " m²";
    examples[active].supplies.forEach(([, rate, unit], i) => {
      const format = amounts[unit === "m³" || unit === "m²" ? 1 : 0];
      rows[i].lastElementChild.textContent = format.format(rate * area) + " " + unit;
    });
  }

  function show(index, animate) {
    animations.forEach(animation => animation.cancel());
    animations = [];
    active = index;
    started = true;
    elapsed = animate ? 0 : cycle - 3000;
    const entry = examples[index];
    hero.querySelector("#trade-name").textContent = entry.trade;
    hero.querySelector("#item-name").textContent = entry.item;
    hero.querySelector(".item use").setAttribute("href", "./icons.svg#" + entry.icon);
    entry.supplies.forEach(([name], i) => { rows[i].firstElementChild.textContent = name; });
    lastArea = null;
    quantities(animate ? 0 : entry.area);
    selectors.forEach((button, i) => button.setAttribute("aria-pressed", String(i === active)));
    entry.pins.forEach(([x, y], i) => {
      const line = leaders[i].querySelector("path");
      const pin = leaders[i].querySelector("circle");
      line.setAttribute("d", lineStarts[i] + "L" + x + " " + y);
      pin.setAttribute("cx", x);
      pin.setAttribute("cy", y);
      if (!animate) return;
      const delay = i * 480;
      animations.push(
        notes[i].animate(
          { opacity: [0, 1], translate: ["0 12px", "0 0"] },
          { duration: 460, delay, fill: "backwards", easing: "ease-out" }
        ),
        line.animate(
          { strokeDashoffset: [1, 0] },
          { duration: 530, delay, fill: "backwards", easing: "ease-in-out" }
        ),
        pin.animate(
          { r: ["7px", "14px", "7px"], opacity: [0, 1, 1] },
          { duration: 650, delay: delay + 330, fill: "backwards" }
        )
      );
    });
    if (animate) {
      rows.forEach((row, i) => animations.push(row.animate(
        { opacity: [0, 1], translate: ["-6px 0", "0 0"] },
        { duration: 310, delay: 1160 + 180 * i, fill: "backwards", easing: "ease-out" }
      )));
    }
  }

  // Only the artwork and its annotations move. Keep reading and click targets still.
  let depth = 0;
  let pointer = 0;
  let drift = 0;
  function trackPointer(event) {
    if (event.pointerType === "mouse") pointer = (event.clientX / innerWidth - .5) * 14;
  }
  function center() { pointer = 0; }
  function scrollDepth() {
    depth = Math.min(88, Math.max(0, -hero.getBoundingClientRect().top / 6));
    parallax();
  }
  function parallax() {
    hero.style.setProperty("--paper-shift", depth * .8 + "px");
    drawing.style.transform = "translate(" + -drift * .7 + "px," + depth * .52 + "px)";
    notes.forEach((note, i) => {
      note.style.setProperty("--drift", drift * [.7, .5, .9][i] + "px");
      note.style.setProperty("--shift", depth * [.38, .65, .28][i] + "px");
    });
  }

  function tick(time) {
    const old = elapsed;
    if (previous !== null) elapsed += time - previous;
    previous = time;
    if (elapsed >= cycle) show((active + 1) % examples.length, true);
    if (Math.abs(pointer - drift) > .03) {
      drift += (pointer - drift) * .1;
      parallax();
    }
    if (Math.floor(elapsed / 100) !== Math.floor(old / 100) || !elapsed) {
      selectors[active].style.setProperty("--progress", (10 + 90 * elapsed / cycle) + "%");
    }
    if (elapsed <= 2550 || old < 2550) {
      const t = Math.max(0, Math.min(1, (elapsed - 500) / 2050));
      quantities(Math.round(examples[active].area * (1 - (1 - t) ** 3)));
    }
    frame = requestAnimationFrame(tick);
  }

  function syncPlayback() {
    const running = !paused && inView && !document.hidden;
    cancelAnimationFrame(frame);
    previous = null;
    window.removeEventListener("scroll", scrollDepth);
    hero.removeEventListener("pointermove", trackPointer);
    hero.removeEventListener("pointerleave", center);
    animations.forEach(animation => {
      if (animation.playState !== "finished") running ? animation.play() : animation.pause();
    });
    if (running) {
      if (!started) show(active, true);
      scrollDepth();
      window.addEventListener("scroll", scrollDepth, { passive: true });
      hero.addEventListener("pointermove", trackPointer);
      hero.addEventListener("pointerleave", center);
      frame = requestAnimationFrame(tick);
    }
    toggle.setAttribute("aria-label", paused ? "Reproducir animación" : "Pausar animación");
    toggle.title = toggle.getAttribute("aria-label");
    toggle.querySelector("use").setAttribute("href", paused ? "./icons.svg#play" : "./icons.svg#pause");
  }

  function pause(value) {
    paused = value;
    if (paused) {
      animations.forEach(animation => animation.cancel());
      animations = [];
      // Complete the entrance if interrupted before the first quantity appears.
      if (!lastArea) show(active, false);
      if (reduce.matches) {
        depth = drift = pointer = 0;
        parallax();
      }
      selectors[active].style.removeProperty("--progress");
    }
    syncPlayback();
  }
  toggle.addEventListener("click", () => pause(!paused));
  selectors.forEach((button, i) => button.addEventListener("click", () => {
    show(i, !paused);
    button.style.removeProperty("--progress");
    syncPlayback();
  }));
  reduce.addEventListener("change", () => pause(reduce.matches));
  document.addEventListener("visibilitychange", syncPlayback);
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncPlayback();
  });
  observer.observe(hero.querySelector(".scene"));
  hero.querySelector(".controls").hidden = false;
  syncPlayback();
}
animateBudget();
