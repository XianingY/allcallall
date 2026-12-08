jest.mock("react-native-keychain", () => ({
  ACCESSIBLE: {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
  },
  ACCESS_CONTROL: {
    BIOMETRY_ANY_OR_DEVICE_PASSCODE: "BIOMETRY_ANY_OR_DEVICE_PASSCODE",
  },
  SECURITY_LEVEL: {
    SECURE_HARDWARE: "SECURE_HARDWARE",
    SECURE_SOFTWARE: "SECURE_SOFTWARE",
  },
  STORAGE_TYPE: {
    AES_GCM: "AES_GCM",
  },
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
  getSupportedBiometryType: jest.fn(),
}));

import * as Keychain from "react-native-keychain";

import secureStorage from "./secureStorage";

describe("native secureStorage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("falls back to SECURE_SOFTWARE when SECURE_HARDWARE keystore fails", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    (Keychain.getSupportedBiometryType as jest.Mock).mockResolvedValue(null);
    (Keychain.setGenericPassword as jest.Mock)
      .mockRejectedValueOnce(new Error("StrongBox unavailable"))
      .mockResolvedValueOnce(true);

    await secureStorage.save("com.allcallall.auth", "user_session", "secret-payload");

    expect(Keychain.setGenericPassword).toHaveBeenNthCalledWith(
      1,
      "user_session",
      "secret-payload",
      expect.objectContaining({
        service: "com.allcallall.auth",
        securityLevel: Keychain.SECURITY_LEVEL.SECURE_HARDWARE,
      }),
    );
    expect(Keychain.setGenericPassword).toHaveBeenNthCalledWith(
      2,
      "user_session",
      "secret-payload",
      expect.objectContaining({
        service: "com.allcallall.auth",
        securityLevel: Keychain.SECURITY_LEVEL.SECURE_SOFTWARE,
      }),
    );
    warnSpy.mockRestore();
  });

  it("uses hardware-backed biometric protection when supported", async () => {
    (Keychain.getSupportedBiometryType as jest.Mock).mockResolvedValue("FaceID");
    (Keychain.setGenericPassword as jest.Mock).mockResolvedValue(true);

    await secureStorage.save("com.allcallall.auth", "user_session", "secret-payload", {
      requireBiometric: true,
    });

    expect(Keychain.setGenericPassword).toHaveBeenCalledTimes(1);
    expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
      "user_session",
      "secret-payload",
      expect.objectContaining({
        service: "com.allcallall.auth",
        securityLevel: Keychain.SECURITY_LEVEL.SECURE_HARDWARE,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
      }),
    );
  });
});
