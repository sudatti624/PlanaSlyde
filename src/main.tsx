/** The same page serves both windows. Each loads only what it needs. */
import "./styles/index.css";

const presenter = new URLSearchParams(window.location.search).get("presenter");
void (presenter === null ? import("./app") : import("./presenter").then(({ startPresenter }) => startPresenter(presenter)));
