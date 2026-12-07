import 'package:flutter/material.dart';

class AppColors {
  static const Color primaryTeal = Color(0xFF00875F);
  static const Color darkTeal = Color(0xFF006B4E);
  static const Color secondaryMint = Color(0xFFBCEEDB);
  static const Color softMintTint = Color(0xFFE6F5ED);
  static const Color backgroundLight = Color(0xFFF5F9F7);
  static const Color surfaceWhite = Color(0xFFFFFFFF);
  static const Color primaryText = Color(0xFF101820);
  static const Color secondaryText = Color(0xFF64748B);
  static const Color textSecondary = secondaryText;
  static const Color primary = primaryTeal;
  static const Color borderLight = Color(0xFFE4ECE8);
  static const Color success = Color(0xFF16A34A);
  static const Color warning = Color(0xFFD97706);
  static const Color error = Color(0xFFDC2626);
  static const Color info = Color(0xFF00875F);
  static const Color darkBackground = Color(0xFF0B1411);
  static const Color darkSurface = Color(0xFF12201B);
}

class AppTheme {
  static ThemeData light() {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: AppColors.backgroundLight,
      colorScheme: const ColorScheme.light(
        primary: AppColors.primaryTeal,
        onPrimary: Colors.white,
        primaryContainer: AppColors.softMintTint,
        secondary: AppColors.darkTeal,
        secondaryContainer: AppColors.secondaryMint,
        surface: AppColors.surfaceWhite,
        error: AppColors.error,
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          minimumSize: const Size(48, 48),
          backgroundColor: AppColors.primaryTeal,
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 48),
          backgroundColor: AppColors.primaryTeal,
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
        ),
      ),
      cardTheme: CardThemeData(
        color: AppColors.surfaceWhite,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: AppColors.borderLight),
        ),
      ),
    );
  }

  static ThemeData dark() {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: AppColors.darkBackground,
      colorScheme: const ColorScheme.dark(
        primary: AppColors.primaryTeal,
        secondary: AppColors.secondaryMint,
        surface: AppColors.darkSurface,
        error: AppColors.error,
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          minimumSize: const Size(48, 48),
          backgroundColor: AppColors.primaryTeal,
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
        ),
      ),
    );
  }
}
