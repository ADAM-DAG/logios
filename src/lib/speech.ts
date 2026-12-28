// Some speech providers use the extension to identify the codec. The original
// file name can include a contact, meeting title or local recording date.
export function speechForm(file: File): FormData {
  const format = file.name.match(/\.(aac|aif|aiff|caf|flac|m4a|m4b|mp3|mp4|mpeg|mpga|oga|ogg|opus|wav|webm|wma)$/i);
  const body = new FormData();
  body.set("file", file, "speech" + (format?.[0].toLowerCase() ?? ""));
  return body;
}
