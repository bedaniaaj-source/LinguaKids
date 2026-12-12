import {afterEach, expect, it, vi} from "vitest";
import {fireEvent, render, screen} from "@testing-library/react";
import {StudentPhotoTool} from "./object-translator";

vi.mock("./scan-objects", () => ({
  scanObjects: async () => ({objects: []}), warmObjectScanner: async () => {},
}));
vi.mock("./visual-search", () => ({searchPhotoObjects: async () => null, prepareVisualModel: async () => {}}));
vi.mock("./online-photo-crop", () => ({
  onlinePhotoCrop: async () => ({
    crop: "base64-crop", box: {left: 16, top: 12, width: 68, height: 76}, width: 100, height: 100,
  }),
}));

afterEach(() => vi.restoreAllMocks());

it("sends a student crop only when requested and keeps the photo result after a quota error", async () => {
  const api = vi.fn().mockResolvedValueOnce({object: {en: "pen", fil: "bolpen"}})
    .mockRejectedValueOnce(new Error("quota"));
  const repository = {config: {CLOUD_VISION_AVAILABLE: true}, api};
  render(<StudentPhotoTool language="en" grade={4} repository={repository} studentToken={"0".repeat(64)} />);
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {
    target: {files: [new File(["photo"], "pen.jpg", {type: "image/jpeg"})]},
  });
  const check = await screen.findByRole("button", {name: "Check this crop online"});
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(check);
  await screen.findByRole("button", {name: "bolpen"});
  expect(api.mock.calls[0][0]).toBe("/v1/ai/student-object-vision");
  expect(api.mock.calls[0][1]).toEqual({crop: "base64-crop", student_token: "0".repeat(64)});
  fireEvent.click(screen.getByRole("button", {name: "Check this crop online"}));
  await screen.findByText(/online photo check is unavailable/i);
  expect(screen.getByRole("button", {name: "bolpen"})).toBeTruthy();
});
