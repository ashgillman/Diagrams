export function connectFractionPlayer(controls, total, onFrame) {
  const previous = controls.querySelector("#previous");
  const play = controls.querySelector("#play");
  const next = controls.querySelector("#next");
  const slider = controls.querySelector("#fraction");
  let fraction = 0;
  let timer;

  function render(value) {
    fraction = value;
    previous.disabled = fraction === 0;
    next.disabled = fraction === total;
    slider.value = fraction;
    slider.setAttribute("aria-valuetext", `${fraction} of ${total} fractions`);
    onFrame(fraction);
  }

  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = fraction === total ? "Replay" : "Play";
  }

  function move(value) {
    render(value);
    pause();
  }

  play.addEventListener("click", () => {
    if (timer !== undefined) {
      pause();
      return;
    }
    if (fraction === total) render(0);
    play.textContent = "Pause";
    timer = setInterval(() => {
      render(fraction + 1);
      if (fraction === total) pause();
    }, 480);
  });

  previous.addEventListener("click", () => move(fraction - 1));
  next.addEventListener("click", () => move(fraction + 1));
  slider.addEventListener("input", () => move(slider.valueAsNumber));
  slider.max = total;
  render(0);
  return () => move(fraction);
}
