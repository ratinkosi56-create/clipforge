import { startMock } from "../worker/test/mockOpenAI.ts";
const m = startMock({}); console.log(m.url);
setInterval(() => {}, 1 << 30);
