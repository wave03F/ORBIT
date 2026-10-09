import { AnimationClip, KeyframeTrack, Quaternion } from "three";

/**
 * Rebuilds a courier run animation clip so it loops seamlessly: samples the
 * source clip's tracks onto a fixed-rate, period-aligned timeline using
 * Catmull-Rom-style interpolation and quaternion-hemisphere correction.
 */
export function makeSeamlessRun(source: AnimationClip): AnimationClip {
  const reference = source.tracks.reduce((best, track) =>
    track.times.length > best.times.length ? track : best,
  );
  const start = reference.times[0];
  const last = reference.times[reference.times.length - 1];
  const intervals = Array.from(reference.times)
    .slice(1)
    .map((time, i) => time - reference.times[i])
    .sort((a, b) => a - b);
  const step = intervals.length ? intervals[Math.floor(intervals.length / 2)] : 1 / 24;
  const period = Math.max(step, last - start + step);
  const frames = Math.max(40, Math.ceil(period * 120));
  const quaternion = new Quaternion();

  const tracks: KeyframeTrack[] = source.tracks.map((track) => {
    const count = track.times.length;
    const size = track.getValueSize();
    const knots = Array.from(track.times, (time) => time - start);
    const samples = Array.from(track.values);
    const isRotation = track.name.endsWith(".quaternion");
    const isMorph = track.name.endsWith(".morphTargetInfluences");

    if (isRotation) {
      for (let i = 1; i < count; i++) {
        let dot = 0;
        for (let c = 0; c < 4; c++) dot += samples[(i - 1) * 4 + c] * samples[i * 4 + c];
        if (dot < 0) for (let c = 0; c < 4; c++) samples[i * 4 + c] *= -1;
      }
    }

    const times: number[] = [];
    const values: number[] = [];
    for (let frame = 0; frame <= frames; frame++) {
      const time = frame === frames ? 0 : (frame / frames) * period;
      times.push((frame / frames) * period);
      let index = 0;
      while (index < count - 1 && knots[index + 1] <= time) index++;
      const previous = (index - 1 + count) % count;
      const next = (index + 1) % count;
      const after = (index + 2) % count;
      const t1 = knots[index];
      const t2 = next === 0 ? period + knots[0] : knots[next];
      const t0 = previous > index ? knots[previous] - period : knots[previous];
      const t3 = after <= next ? knots[after] + period : knots[after];
      const afterTime = t3 <= t2 ? t3 + period : t3;
      const length = Math.max(t2 - t1, 1e-6);
      const u = Math.max(0, Math.min(1, (time - t1) / length));

      for (let c = 0; c < size; c++) {
        const p0 = samples[previous * size + c];
        const p1 = samples[index * size + c];
        const p2 = samples[next * size + c];
        const p3 = samples[after * size + c];
        const a = count < 3 ? 0 : ((p2 - p0) / Math.max(t2 - t0, 1e-6)) * length;
        const b = count < 3 ? 0 : ((p3 - p1) / Math.max(afterTime - t1, 1e-6)) * length;
        values.push(
          count === 1
            ? p1
            : isMorph
              ? p1 + (p2 - p1) * u
              : (2 * u ** 3 - 3 * u ** 2 + 1) * p1 +
                (u ** 3 - 2 * u ** 2 + u) * a +
                (-2 * u ** 3 + 3 * u ** 2) * p2 +
                (u ** 3 - u ** 2) * b,
        );
      }
      if (isRotation) {
        quaternion.fromArray(values, values.length - 4).normalize();
        quaternion.toArray(values, values.length - 4);
      }
    }

    const result = track.clone();
    result.times = new Float32Array(times);
    result.values = new Float32Array(values);
    return result;
  });

  return new AnimationClip("Courier_Run_Seamless", period, tracks);
}
