/**
 * Records a self-playing page to video. Shared by the flow and the
 * architecture animations: both pages play on their own under `#record` and
 * set `document.documentElement.dataset.done = "1"` when they finish.
 *
 * Drives Chrome through playwright-core, captures every frame the page
 * paints, and encodes an H.264 MP4 (or a GIF) with ffmpeg.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * @param {object} o
 * @param {string} o.html    the standalone page
 * @param {string} o.hash    the page's mode fragment, without `#`
 * @param {string} o.out     an .mp4 or .gif path
 * @param {number} o.width
 * @param {number} o.height
 * @param {string} [o.speed] playback speed passed as `?speed=`
 * @param {string} [o.channel] the Chrome channel
 * @param {string} [o.fps]   GIF only
 * @param {number} [o.gifWidth] GIF only
 */
export async function record({ html, hash, out, width, height, speed = "1", channel = "chrome", fps = "12", gifWidth }) {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
  const work = mkdtempSync(join(tmpdir(), "act-record-"));
  const page_path = join(work, "page.html");
  writeFileSync(page_path, html);
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel });
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const cdp = await page.context().newCDPSession(page);
    const frames = [];
    cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
      const file = join(work, `f${String(frames.length).padStart(6, "0")}.jpg`);
      writeFileSync(file, Buffer.from(data, "base64"));
      frames.push({ file, t: metadata.timestamp });
      await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await page.goto(`${pathToFileURL(page_path)}?speed=${speed}#${hash}`);
    await page.evaluate(() => document.fonts.ready);
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: width, maxHeight: height });
    await page.waitForFunction(() => document.documentElement.dataset.done === "1", null, { timeout: 30 * 60_000, polling: 500 });
    await page.waitForTimeout(800);
    await cdp.send("Page.stopScreencast");
    // A narrated page lists the clips it played, each with the wall-clock second it started.
    const voice = (await page.evaluate(() => window.__recordAudio?.() ?? [])) ?? [];
    if (!frames.length) throw new Error("no frames captured");
    // the screencast only sends changed frames; hold each one until the next
    const list = frames
      .map((f, i) => `file '${f.file}'\nduration ${Math.max(1 / 60, (frames[i + 1]?.t ?? f.t + 1) - f.t).toFixed(4)}`)
      .join("\n");
    writeFileSync(join(work, "frames.txt"), `${list}\nfile '${frames.at(-1).file}'\n`);
    const input = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(work, "frames.txt")];
    if (out.endsWith(".gif")) {
      // a GIF for READMEs, which can't embed video: fewer frames, half size, one shared palette
      const gif_width = gifWidth ?? Math.round(width / 2);
      execFileSync("ffmpeg", [...input, "-vf",
        `fps=${fps},scale=${gif_width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        "-loop", "0", out], { stdio: "inherit" });
    } else if (!voice.length)
      execFileSync("ffmpeg", [...input,
        "-vf", `fps=30,scale=${width}:${height}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "18",
        "-movflags", "+faststart", out], { stdio: "inherit" });
    else {
      // Each clip starts where the page played it, relative to the first frame.
      const clips = voice.map((v, i) => {
        const file = join(work, `v${i}.m4a`);
        writeFileSync(file, Buffer.from(v.src.split(",")[1], "base64"));
        return { file, ms: Math.max(0, Math.round((v.at - frames[0].t) * 1000)) };
      });
      const delays = clips.map((c, i) => `[${i + 1}:a]adelay=${c.ms}|${c.ms}[a${i}]`).join(";");
      const mix = `${delays};${clips.map((_, i) => `[a${i}]`).join("")}amix=inputs=${clips.length}:normalize=0[aout]`;
      execFileSync("ffmpeg", [...input, ...clips.flatMap((c) => ["-i", c.file]),
        "-filter_complex", mix, "-map", "0:v", "-map", "[aout]",
        "-vf", `fps=30,scale=${width}:${height}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "18",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out], { stdio: "inherit" });
    }
    console.log(`video: ${out} (${frames.length} frames, ${(frames.at(-1).t - frames[0].t).toFixed(1)} s)`);
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
}
