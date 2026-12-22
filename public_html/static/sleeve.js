(() => {
  const deck = document.querySelector(".release");
  const sleeve = deck.querySelector(".pressing");
  const flip = deck.querySelector(".flip");
  function changeSide() {
    const turned = deck.classList.toggle("turned");
    sleeve.setAttribute("aria-pressed", String(turned));
    sleeve.setAttribute(
      "aria-label",
      turned ? "Show the front cover" : deck.dataset.cover + ". " + deck.dataset.label
    );
    flip.querySelector("span").textContent = turned ? "Back to the cover" : deck.dataset.label;
    deck.querySelector(".notes").textContent = turned ? deck.querySelector(".back").innerText : deck.dataset.cover;
  }
  sleeve.addEventListener("click", changeSide);
  flip.addEventListener("click", changeSide);
})();
