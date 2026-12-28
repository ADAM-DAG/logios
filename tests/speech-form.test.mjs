import { test } from "node:test";
import assert from "node:assert/strict";
import { speechForm } from "../src/lib/speech.ts";

test("transcription passes the codec and bytes without the recording name", async () => {
  for (const [file, expected] of [["Private meeting.WAV", "speech.wav"], ["Client name.webm", "speech.webm"], ["Subject.confidential", "speech"]]) {
    const body = speechForm(new File(["test clip"], file, { type: "audio/wav" }));
    assert.deepEqual([...body.keys()], ["file"]);
    const upload = body.get("file");
    assert.equal(upload.name, expected);
    assert.equal(upload.type, "audio/wav");
    assert.equal(await upload.text(), "test clip");
  }
});
