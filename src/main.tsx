/** The same page serves both windows, and OBS. Each loads only what it needs. */
import "./styles/index.css";

const parameters = new URLSearchParams(window.location.search);
const presenter = parameters.get("presenter");
if (parameters.has("live")) void import("./live").then(({ startLive }) => startLive());
else if (presenter !== null) void import("./presenter").then(({ startPresenter }) => startPresenter(presenter));
else void import("./app");
