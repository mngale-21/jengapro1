import { spawn } from "node:child_process";
const action = process.argv[2];
if (!["start", "dev"].includes(action)) throw Error("Choose dev or start");
const children = ["api", "web"].map((name) =>
  spawn(process.execPath, [process.env.npm_execpath, "run", action, "--workspace=@jengapro/" + name], {
    stdio: "inherit",
    windowsHide: true,
  }),
);
for (const child of children)
  child.on("exit", (code) => {
    if (code) process.exitCode = code;
  });
