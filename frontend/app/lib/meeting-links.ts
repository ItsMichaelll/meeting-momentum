export function meetingUrl(id: string) {
  return `/meetings/details/?id=${encodeURIComponent(id)}`;
}
