# TOKA Design System — Flutter Theme Specification
> v1.0 · Suporte a Light Theme e Dark Theme · Baseado no TOKA Design System v1.0

---

## Sumário

1. [Tokens de Cor](#1-tokens-de-cor)
2. [ColorScheme Flutter](#2-colorscheme-flutter)
3. [Tipografia](#3-tipografia)
4. [Arredondamento (Shape)](#4-arredondamento-shape)
5. [Espaçamento](#5-espaçamento)
6. [ThemeData Completo](#6-themedata-completo)
7. [Componentes — Temas de Widget](#7-componentes--temas-de-widget)
8. [Dark Theme Override](#8-dark-theme-override)
9. [Tokens CSS → Dart Constants](#9-tokens-css--dart-constants)
10. [Uso no App](#10-uso-no-app)

---

## 1. Tokens de Cor

### Paleta Ink (Neutros escuros)

```dart
// lib/theme/toka_colors.dart

abstract class TokaColors {
  // Ink scale
  static const Color ink       = Color(0xFF111111); // Cor principal da marca
  static const Color inkSoft   = Color(0xFF333333); // Textos secundários
  static const Color inkMuted  = Color(0xFF777777); // Labels e metadados
  static const Color inkGhost  = Color(0xFFBBBBBB); // Placeholder, desabilitado

  // Paper scale
  static const Color paper     = Color(0xFFF4F3F1); // Background principal
  static const Color paperWarm = Color(0xFFEDEDEA); // Superfícies secundárias
  static const Color white     = Color(0xFFFFFFFF); // Superfície elevada (cards)

  // Accent scale (azul funcional — nunca como cor de marca principal)
  static const Color accent      = Color(0xFF355872); // Ações e foco
  static const Color accentMid   = Color(0xFF7AAACE); // Containers e apoio
  static const Color accentLight = Color(0xFF9CD5FF); // Highlights e tags
  static const Color accentPale  = Color(0xFFDCF0FF); // Fundo de badges

  // Semantic
  static const Color success = Color(0xFF2E7D32);
  static const Color warning = Color(0xFFF57C00);
  static const Color error   = Color(0xFFC62828);

  // Dark mode surfaces
  static const Color darkSurface    = Color(0xFF1A1A1A);
  static const Color darkSurfaceAlt = Color(0xFF222222);
  static const Color darkElevated   = Color(0xFF2A2A2A);
  static const Color darkBorder     = Color(0xFF333333);
}
```

---

## 2. ColorScheme Flutter

### Light ColorScheme

```dart
// lib/theme/toka_color_scheme.dart

const ColorScheme tokaLightColorScheme = ColorScheme(
  brightness: Brightness.light,

  // Primário → Ink (preto quente da marca)
  primary:          TokaColors.ink,
  onPrimary:        TokaColors.white,
  primaryContainer: TokaColors.inkSoft,
  onPrimaryContainer: TokaColors.white,

  // Secundário → Accent (azul funcional)
  secondary:          TokaColors.accent,
  onSecondary:        TokaColors.white,
  secondaryContainer: TokaColors.accentPale,
  onSecondaryContainer: TokaColors.accent,

  // Terciário → Accent Mid
  tertiary:          TokaColors.accentMid,
  onTertiary:        TokaColors.white,
  tertiaryContainer: TokaColors.accentLight,
  onTertiaryContainer: TokaColors.accent,

  // Erro
  error:          TokaColors.error,
  onError:        TokaColors.white,
  errorContainer: Color(0xFFFFDAD6),
  onErrorContainer: Color(0xFF410002),

  // Superfícies
  surface:          TokaColors.white,
  onSurface:        TokaColors.ink,
  surfaceContainerHighest: TokaColors.paperWarm,
  surfaceContainerHigh:    TokaColors.paper,
  surfaceContainer:        TokaColors.paper,
  surfaceContainerLow:     TokaColors.white,
  surfaceContainerLowest:  TokaColors.white,

  // Misc
  onSurfaceVariant: TokaColors.inkMuted,
  outline:          TokaColors.inkGhost,
  outlineVariant:   Color(0xFFDDDCDA),
  shadow:           TokaColors.ink,
  scrim:            TokaColors.ink,
  inverseSurface:   TokaColors.ink,
  onInverseSurface: TokaColors.paper,
  inversePrimary:   TokaColors.accentMid,
);
```

### Dark ColorScheme

```dart
const ColorScheme tokaDarkColorScheme = ColorScheme(
  brightness: Brightness.dark,

  primary:          TokaColors.white,
  onPrimary:        TokaColors.ink,
  primaryContainer: TokaColors.inkSoft,
  onPrimaryContainer: TokaColors.white,

  secondary:          TokaColors.accentLight,
  onSecondary:        TokaColors.accent,
  secondaryContainer: TokaColors.accent,
  onSecondaryContainer: TokaColors.accentPale,

  tertiary:          TokaColors.accentMid,
  onTertiary:        TokaColors.ink,
  tertiaryContainer: Color(0xFF1E3A4A),
  onTertiaryContainer: TokaColors.accentLight,

  error:          Color(0xFFFFB4AB),
  onError:        Color(0xFF690005),
  errorContainer: Color(0xFF93000A),
  onErrorContainer: Color(0xFFFFDAD6),

  surface:          TokaColors.darkSurface,
  onSurface:        TokaColors.paper,
  surfaceContainerHighest: TokaColors.darkElevated,
  surfaceContainerHigh:    TokaColors.darkSurfaceAlt,
  surfaceContainer:        TokaColors.darkSurface,
  surfaceContainerLow:     Color(0xFF141414),
  surfaceContainerLowest:  Color(0xFF0D0D0D),

  onSurfaceVariant: TokaColors.inkGhost,
  outline:          TokaColors.inkSoft,
  outlineVariant:   TokaColors.darkBorder,
  shadow:           Colors.black,
  scrim:            Colors.black,
  inverseSurface:   TokaColors.paper,
  onInverseSurface: TokaColors.ink,
  inversePrimary:   TokaColors.ink,
);
```

---

## 3. Tipografia

> Fontes: **DM Sans** (interface) e **DM Mono** (código/tokens).
> Adicione ao `pubspec.yaml`:
> ```yaml
> fonts:
>   - family: DM Sans
>     fonts:
>       - asset: assets/fonts/DMSans-Light.ttf    # weight: 300
>       - asset: assets/fonts/DMSans-Regular.ttf  # weight: 400
>       - asset: assets/fonts/DMSans-Medium.ttf   # weight: 500
>       - asset: assets/fonts/DMSans-Bold.ttf     # weight: 700
>   - family: DM Mono
>     fonts:
>       - asset: assets/fonts/DMMono-Regular.ttf  # weight: 400
> ```
> Ou use o pacote `google_fonts`.

```dart
// lib/theme/toka_typography.dart

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart'; // opcional

abstract class TokaTypography {
  static TextTheme get textTheme => TextTheme(
    // DISPLAY — 96px / weight 300 / tracking -4%
    displayLarge: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 96,
      fontWeight: FontWeight.w300,
      letterSpacing: -3.84, // -4% de 96px
      height: 1.1,
    ),

    // HEADING 1 — 64px / weight 700 / tracking -3%
    displayMedium: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 64,
      fontWeight: FontWeight.w700,
      letterSpacing: -1.92, // -3% de 64px
      height: 1.15,
    ),

    // HEADING 2 — 48px / weight 700 / tracking -2%
    displaySmall: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 48,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.96, // -2% de 48px
      height: 1.2,
    ),

    // HEADING 3 — 36px / weight 500 / tracking -1%
    headlineLarge: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 36,
      fontWeight: FontWeight.w500,
      letterSpacing: -0.36, // -1% de 36px
      height: 1.25,
    ),

    // HEADING 4 — 28px / weight 500
    headlineMedium: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 28,
      fontWeight: FontWeight.w500,
      letterSpacing: 0,
      height: 1.3,
    ),

    headlineSmall: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 24,
      fontWeight: FontWeight.w500,
      height: 1.35,
    ),

    // BODY LARGE — 18px / weight 400 / line-height 1.7
    bodyLarge: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 18,
      fontWeight: FontWeight.w400,
      height: 1.7,
      letterSpacing: 0,
    ),

    // BODY — 15px / weight 400 / line-height 1.6
    bodyMedium: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.6,
      letterSpacing: 0,
    ),

    bodySmall: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 13,
      fontWeight: FontWeight.w400,
      height: 1.5,
    ),

    // CAPTION — 11px / weight 500 / tracking +12%
    labelLarge: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 13,
      fontWeight: FontWeight.w500,
      letterSpacing: 0,
    ),

    labelMedium: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 11,
      fontWeight: FontWeight.w500,
      letterSpacing: 1.32, // +12% de 11px
      height: 1.4,
    ),

    labelSmall: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 10,
      fontWeight: FontWeight.w500,
      letterSpacing: 1.2,
    ),

    // TÍTULO DE CARD / ITEM
    titleLarge: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 20,
      fontWeight: FontWeight.w700,
      height: 1.3,
    ),

    titleMedium: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 16,
      fontWeight: FontWeight.w500,
      height: 1.4,
    ),

    titleSmall: TextStyle(
      fontFamily: 'DM Sans',
      fontSize: 14,
      fontWeight: FontWeight.w500,
      height: 1.4,
    ),
  );

  // Estilo MONO — para tokens, labels técnicos e código
  static const TextStyle mono = TextStyle(
    fontFamily: 'DM Mono',
    fontSize: 13,
    fontWeight: FontWeight.w400,
    height: 1.5,
    letterSpacing: 0,
  );
}
```

---

## 4. Arredondamento (Shape)

```dart
// lib/theme/toka_shapes.dart

import 'package:flutter/material.dart';

abstract class TokaShapes {
  // none — 0px — NUNCA usar (contra a DNA da marca)
  static const BorderRadius none      = BorderRadius.zero;

  // sm — 6px — Tooltips, tags
  static const BorderRadius sm        = BorderRadius.all(Radius.circular(6));

  // md — 12px — Botões sm, inputs
  static const BorderRadius md        = BorderRadius.all(Radius.circular(12));

  // lg — 20px — Botões md, fields (padrão)
  static const BorderRadius lg        = BorderRadius.all(Radius.circular(20));

  // xl — 32px — Cards, painéis
  static const BorderRadius xl        = BorderRadius.all(Radius.circular(32));

  // 2xl — 48px — Modais, hero
  static const BorderRadius xxl       = BorderRadius.all(Radius.circular(48));

  // full — 9999px — Pills, avatares, progress bars
  static const BorderRadius full      = BorderRadius.all(Radius.circular(9999));

  // ShapeBorder equivalentes para uso em componentes Flutter
  static const RoundedRectangleBorder shapeSm   = RoundedRectangleBorder(borderRadius: sm);
  static const RoundedRectangleBorder shapeMd   = RoundedRectangleBorder(borderRadius: md);
  static const RoundedRectangleBorder shapeLg   = RoundedRectangleBorder(borderRadius: lg);
  static const RoundedRectangleBorder shapeXl   = RoundedRectangleBorder(borderRadius: xl);
  static const RoundedRectangleBorder shapeXxl  = RoundedRectangleBorder(borderRadius: xxl);
  static const StadiumBorder          shapeFull = StadiumBorder();
}
```

---

## 5. Espaçamento

```dart
// lib/theme/toka_spacing.dart

// Grade base de 4px. Todos os valores são múltiplos de 4.
abstract class TokaSpacing {
  static const double sp1  = 4;   // Íconos internos
  static const double sp2  = 8;   // Gap ícone + texto
  static const double sp3  = 12;  // Padding de badge
  static const double sp4  = 16;  // Padding de botão sm / padding base
  static const double sp6  = 24;  // Padding de card
  static const double sp8  = 32;  // Gap entre seções
  static const double sp12 = 48;  // Padding de hero
  static const double sp16 = 64;  // Margem de page
  static const double sp24 = 96;  // Separação de seções
}
```

---

## 6. ThemeData Completo

```dart
// lib/theme/toka_theme.dart

import 'package:flutter/material.dart';
import 'toka_colors.dart';
import 'toka_color_scheme.dart';
import 'toka_typography.dart';
import 'toka_shapes.dart';
import 'toka_spacing.dart';

abstract class TokaTheme {

  // ─── ANIMAÇÕES ────────────────────────────────────────────────
  // --ease-spring: cubic-bezier(.34,1.56,.64,1) → sem equivalente direto no Flutter
  // Use Curves.elasticOut como aproximação para hover/press
  static const Duration durBase    = Duration(milliseconds: 220);
  static const Curve    easeSpring = Curves.easeOutBack; // aproximação de spring

  // ─── SOMBRAS ──────────────────────────────────────────────────
  static List<BoxShadow> get elevatedShadow => [
    BoxShadow(
      color: TokaColors.ink.withOpacity(0.08),
      blurRadius: 16,
      offset: const Offset(0, 4),
    ),
  ];

  static List<BoxShadow> get inkShadow => [
    const BoxShadow(
      color: TokaColors.ink,
      offset: Offset(3, 3),
      blurRadius: 0,
    ),
  ];

  // ─── LIGHT THEME ──────────────────────────────────────────────
  static ThemeData get light => ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    colorScheme: tokaLightColorScheme,
    textTheme: TokaTypography.textTheme,
    fontFamily: 'DM Sans',

    // Scaffold
    scaffoldBackgroundColor: TokaColors.paper,

    // AppBar
    appBarTheme: AppBarTheme(
      backgroundColor: TokaColors.paper,
      foregroundColor: TokaColors.ink,
      elevation: 0,
      scrolledUnderElevation: 1,
      shadowColor: TokaColors.ink.withOpacity(0.06),
      titleTextStyle: TokaTypography.textTheme.titleLarge?.copyWith(
        color: TokaColors.ink,
      ),
      iconTheme: const IconThemeData(color: TokaColors.ink),
    ),

    // ElevatedButton → Primary
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: TokaColors.ink,
        foregroundColor: TokaColors.white,
        disabledBackgroundColor: TokaColors.inkGhost,
        disabledForegroundColor: TokaColors.white,
        elevation: 0,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
        shape: TokaShapes.shapeFull,
        textStyle: TokaTypography.textTheme.labelLarge?.copyWith(
          fontWeight: FontWeight.w600,
        ),
        animationDuration: durBase,
      ),
    ),

    // FilledButton → Accent
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: TokaColors.accent,
        foregroundColor: TokaColors.white,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
        shape: TokaShapes.shapeFull,
        textStyle: TokaTypography.textTheme.labelLarge?.copyWith(
          fontWeight: FontWeight.w600,
        ),
      ),
    ),

    // OutlinedButton → Outline
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: TokaColors.ink,
        side: const BorderSide(color: TokaColors.ink, width: 1.5),
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
        shape: TokaShapes.shapeFull,
        textStyle: TokaTypography.textTheme.labelLarge?.copyWith(
          fontWeight: FontWeight.w600,
        ),
      ),
    ),

    // TextButton → Ghost
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: TokaColors.inkSoft,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp4,
          vertical: TokaSpacing.sp3,
        ),
        shape: TokaShapes.shapeFull,
        textStyle: TokaTypography.textTheme.labelLarge,
      ),
    ),

    // InputDecoration → Fields
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: TokaColors.white,
      hintStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.inkGhost,
      ),
      labelStyle: TokaTypography.textTheme.labelMedium?.copyWith(
        color: TokaColors.inkMuted,
      ),
      floatingLabelStyle: TokaTypography.textTheme.labelMedium?.copyWith(
        color: TokaColors.accent,
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: TokaSpacing.sp6,
        vertical: TokaSpacing.sp4,
      ),
      // Variante padrão (radius-lg)
      border: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: BorderSide(color: TokaColors.inkGhost.withOpacity(0.5)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: BorderSide(color: TokaColors.inkGhost.withOpacity(0.5)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: const BorderSide(color: TokaColors.accent, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: const BorderSide(color: TokaColors.error),
      ),
    ),

    // Card
    cardTheme: CardThemeData(
      color: TokaColors.white,
      elevation: 0,
      shadowColor: TokaColors.ink.withOpacity(0.08),
      shape: TokaShapes.shapeXl,
      margin: EdgeInsets.zero,
    ),

    // Chip → Tags & Badges
    chipTheme: ChipThemeData(
      backgroundColor: TokaColors.paperWarm,
      selectedColor: TokaColors.ink,
      labelStyle: TokaTypography.textTheme.labelMedium,
      padding: const EdgeInsets.symmetric(
        horizontal: TokaSpacing.sp3,
        vertical: TokaSpacing.sp1,
      ),
      shape: TokaShapes.shapeFull,
      side: BorderSide.none,
    ),

    // Dialog → Modal (radius-2xl)
    dialogTheme: DialogThemeData(
      backgroundColor: TokaColors.white,
      elevation: 0,
      shape: TokaShapes.shapeXxl,
      titleTextStyle: TokaTypography.textTheme.headlineMedium?.copyWith(
        color: TokaColors.ink,
      ),
      contentTextStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.inkSoft,
      ),
    ),

    // BottomSheet
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: TokaColors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.only(
          topLeft: Radius.circular(48),
          topRight: Radius.circular(48),
        ),
      ),
      elevation: 0,
    ),

    // Switch → Toggle
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return TokaColors.white;
        return TokaColors.inkGhost;
      }),
      trackColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return TokaColors.ink;
        return TokaColors.paperWarm;
      }),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),

    // Checkbox
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return TokaColors.ink;
        return Colors.transparent;
      }),
      checkColor: WidgetStateProperty.all(TokaColors.white),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.all(Radius.circular(6)),
      ),
      side: const BorderSide(color: TokaColors.inkMuted, width: 1.5),
    ),

    // ListTile → Lista/Item
    listTileTheme: ListTileThemeData(
      tileColor: Colors.transparent,
      selectedTileColor: TokaColors.accentPale,
      contentPadding: const EdgeInsets.symmetric(
        horizontal: TokaSpacing.sp6,
        vertical: TokaSpacing.sp2,
      ),
      titleTextStyle: TokaTypography.textTheme.titleSmall?.copyWith(
        color: TokaColors.ink,
        fontWeight: FontWeight.w600,
      ),
      subtitleTextStyle: TokaTypography.textTheme.bodySmall?.copyWith(
        color: TokaColors.inkMuted,
      ),
      shape: TokaShapes.shapeXl,
    ),

    // NavigationBar (bottom nav)
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: TokaColors.white,
      indicatorColor: TokaColors.accentPale,
      iconTheme: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return const IconThemeData(color: TokaColors.accent, size: 24);
        }
        return const IconThemeData(color: TokaColors.inkMuted, size: 24);
      }),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return TokaTypography.textTheme.labelSmall?.copyWith(
            color: TokaColors.accent,
            fontWeight: FontWeight.w600,
          );
        }
        return TokaTypography.textTheme.labelSmall?.copyWith(
          color: TokaColors.inkMuted,
        );
      }),
      elevation: 0,
      shadowColor: TokaColors.ink.withOpacity(0.06),
    ),

    // Divider
    dividerTheme: DividerThemeData(
      color: TokaColors.inkGhost.withOpacity(0.3),
      thickness: 1,
      space: 0,
    ),

    // ProgressIndicator
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: TokaColors.ink,
      linearTrackColor: TokaColors.paperWarm,
      circularTrackColor: TokaColors.paperWarm,
      linearMinHeight: 6,
    ),

    // FloatingActionButton
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: TokaColors.ink,
      foregroundColor: TokaColors.white,
      elevation: 0,
      shape: StadiumBorder(),
    ),

    // SnackBar → Toast/Notificação
    snackBarTheme: SnackBarThemeData(
      backgroundColor: TokaColors.ink,
      contentTextStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.white,
      ),
      shape: TokaShapes.shapeLg,
      behavior: SnackBarBehavior.floating,
      elevation: 0,
    ),

    // TabBar
    tabBarTheme: TabBarThemeData(
      labelColor: TokaColors.ink,
      unselectedLabelColor: TokaColors.inkMuted,
      labelStyle: TokaTypography.textTheme.labelLarge?.copyWith(
        fontWeight: FontWeight.w600,
      ),
      unselectedLabelStyle: TokaTypography.textTheme.labelLarge,
      indicatorColor: TokaColors.ink,
      indicatorSize: TabBarIndicatorSize.label,
      dividerColor: TokaColors.inkGhost.withOpacity(0.2),
    ),

    // Tooltip
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(
        color: TokaColors.ink,
        borderRadius: TokaShapes.sm,
      ),
      textStyle: TokaTypography.textTheme.bodySmall?.copyWith(
        color: TokaColors.white,
      ),
      padding: const EdgeInsets.symmetric(
        horizontal: TokaSpacing.sp3,
        vertical: TokaSpacing.sp2,
      ),
    ),

    // PopupMenu
    popupMenuTheme: PopupMenuThemeData(
      color: TokaColors.white,
      elevation: 8,
      shadowColor: TokaColors.ink.withOpacity(0.12),
      shape: TokaShapes.shapeMd,
      textStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.ink,
      ),
    ),
  );
}
```

---

## 7. Componentes — Temas de Widget

### Botões por Variante

```dart
// lib/theme/toka_button_styles.dart

abstract class TokaButtonStyles {

  // Primary — fundo Ink, texto branco
  static final ButtonStyle primary = ElevatedButton.styleFrom(
    backgroundColor: TokaColors.ink,
    foregroundColor: TokaColors.white,
    shape: TokaShapes.shapeFull,
    elevation: 0,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Accent — fundo #355872, texto branco
  static final ButtonStyle accent = ElevatedButton.styleFrom(
    backgroundColor: TokaColors.accent,
    foregroundColor: TokaColors.white,
    shape: TokaShapes.shapeFull,
    elevation: 0,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Outline — transparente, borda Ink
  static final ButtonStyle outline = OutlinedButton.styleFrom(
    foregroundColor: TokaColors.ink,
    side: const BorderSide(color: TokaColors.ink, width: 1.5),
    shape: TokaShapes.shapeFull,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Tonal — fundo accentPale, texto accent
  static final ButtonStyle tonal = FilledButton.tonalFrom(
    backgroundColor: TokaColors.accentPale,
    foregroundColor: TokaColors.accent,
    shape: TokaShapes.shapeFull,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Ghost — sem fundo, texto inkSoft
  static final ButtonStyle ghost = TextButton.styleFrom(
    foregroundColor: TokaColors.inkSoft,
    shape: TokaShapes.shapeFull,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp4,
      vertical: TokaSpacing.sp3,
    ),
  );

  // Ink Shadow — borda + sombra sólida
  static final ButtonStyle inkShadow = OutlinedButton.styleFrom(
    foregroundColor: TokaColors.ink,
    side: const BorderSide(color: TokaColors.ink, width: 1.5),
    shape: TokaShapes.shapeFull,
    padding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
    shadowColor: TokaColors.ink,
    elevation: 3,
  );

  // Tamanhos
  static EdgeInsets get paddingSm  => const EdgeInsets.symmetric(horizontal: 16, vertical: 8);
  static EdgeInsets get paddingMd  => const EdgeInsets.symmetric(horizontal: 24, vertical: 12);
  static EdgeInsets get paddingLg  => const EdgeInsets.symmetric(horizontal: 32, vertical: 16);
  static EdgeInsets get paddingXl  => const EdgeInsets.symmetric(horizontal: 40, vertical: 20);
}
```

### Inputs por Variante

```dart
// lib/theme/toka_input_styles.dart

abstract class TokaInputStyles {

  // Padrão — radius-lg (20px)
  static InputDecoration standard({
    String? hint,
    String? label,
    Widget? prefixIcon,
    Widget? suffixIcon,
  }) => InputDecoration(
    hintText: hint,
    labelText: label,
    prefixIcon: prefixIcon,
    suffixIcon: suffixIcon,
    filled: true,
    fillColor: TokaColors.white,
    border: OutlineInputBorder(borderRadius: TokaShapes.lg),
    contentPadding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Pill — radius-full
  static InputDecoration pill({
    String? hint,
    Widget? prefixIcon,
    Widget? suffixIcon,
  }) => InputDecoration(
    hintText: hint,
    prefixIcon: prefixIcon,
    suffixIcon: suffixIcon,
    filled: true,
    fillColor: TokaColors.paperWarm,
    border: OutlineInputBorder(borderRadius: TokaShapes.full),
    enabledBorder: OutlineInputBorder(
      borderRadius: TokaShapes.full,
      borderSide: BorderSide.none,
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: TokaShapes.full,
      borderSide: const BorderSide(color: TokaColors.accent, width: 2),
    ),
    contentPadding: const EdgeInsets.symmetric(
      horizontal: TokaSpacing.sp6,
      vertical: TokaSpacing.sp4,
    ),
  );

  // Underline
  static InputDecoration underline({String? hint, String? label}) => InputDecoration(
    hintText: hint,
    labelText: label,
    filled: false,
    border: const UnderlineInputBorder(
      borderSide: BorderSide(color: TokaColors.inkGhost),
    ),
    focusedBorder: const UnderlineInputBorder(
      borderSide: BorderSide(color: TokaColors.accent, width: 2),
    ),
    contentPadding: const EdgeInsets.symmetric(
      horizontal: 0,
      vertical: TokaSpacing.sp3,
    ),
  );
}
```

---

## 8. Dark Theme Override

```dart
// Adicionar ao TokaTheme (continuação de toka_theme.dart)

extension TokaThemeDark on TokaTheme {
  static ThemeData get dark => ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: tokaDarkColorScheme,
    textTheme: TokaTypography.textTheme,
    fontFamily: 'DM Sans',

    scaffoldBackgroundColor: TokaColors.darkSurface,

    appBarTheme: AppBarTheme(
      backgroundColor: TokaColors.darkSurface,
      foregroundColor: TokaColors.paper,
      elevation: 0,
      scrolledUnderElevation: 1,
      shadowColor: Colors.black.withOpacity(0.3),
      titleTextStyle: TokaTypography.textTheme.titleLarge?.copyWith(
        color: TokaColors.paper,
      ),
      iconTheme: const IconThemeData(color: TokaColors.paper),
    ),

    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: TokaColors.white,
        foregroundColor: TokaColors.ink,
        elevation: 0,
        shape: TokaShapes.shapeFull,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
      ),
    ),

    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: TokaColors.accentLight,
        foregroundColor: TokaColors.accent,
        shape: TokaShapes.shapeFull,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
      ),
    ),

    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: TokaColors.paper,
        side: const BorderSide(color: TokaColors.inkSoft, width: 1.5),
        shape: TokaShapes.shapeFull,
        padding: const EdgeInsets.symmetric(
          horizontal: TokaSpacing.sp6,
          vertical: TokaSpacing.sp4,
        ),
      ),
    ),

    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: TokaColors.darkSurfaceAlt,
      hintStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.inkMuted,
      ),
      floatingLabelStyle: TokaTypography.textTheme.labelMedium?.copyWith(
        color: TokaColors.accentLight,
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: TokaSpacing.sp6,
        vertical: TokaSpacing.sp4,
      ),
      border: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: const BorderSide(color: TokaColors.darkBorder),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: const BorderSide(color: TokaColors.darkBorder),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: TokaShapes.lg,
        borderSide: const BorderSide(color: TokaColors.accentLight, width: 2),
      ),
    ),

    cardTheme: const CardThemeData(
      color: TokaColors.darkSurfaceAlt,
      elevation: 0,
      shape: TokaShapes.shapeXl,
      margin: EdgeInsets.zero,
    ),

    chipTheme: ChipThemeData(
      backgroundColor: TokaColors.darkElevated,
      selectedColor: TokaColors.accentMid,
      labelStyle: TokaTypography.textTheme.labelMedium?.copyWith(
        color: TokaColors.paper,
      ),
      shape: TokaShapes.shapeFull,
      side: BorderSide.none,
    ),

    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return TokaColors.ink;
        return TokaColors.inkGhost;
      }),
      trackColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return TokaColors.accentLight;
        return TokaColors.darkElevated;
      }),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),

    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: TokaColors.darkSurfaceAlt,
      indicatorColor: TokaColors.accent.withOpacity(0.3),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return const IconThemeData(color: TokaColors.accentLight, size: 24);
        }
        return IconThemeData(color: TokaColors.inkGhost, size: 24);
      }),
      elevation: 0,
    ),

    dividerTheme: const DividerThemeData(
      color: TokaColors.darkBorder,
      thickness: 1,
      space: 0,
    ),

    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: TokaColors.accentLight,
      linearTrackColor: TokaColors.darkElevated,
      circularTrackColor: TokaColors.darkElevated,
      linearMinHeight: 6,
    ),

    snackBarTheme: SnackBarThemeData(
      backgroundColor: TokaColors.paper,
      contentTextStyle: TokaTypography.textTheme.bodyMedium?.copyWith(
        color: TokaColors.ink,
      ),
      shape: TokaShapes.shapeLg,
      behavior: SnackBarBehavior.floating,
      elevation: 0,
    ),
  );
}
```

---

## 9. Tokens CSS → Dart Constants

Tabela de referência cruzada:

| Token CSS           | Valor       | Constante Dart                          |
|---------------------|-------------|-----------------------------------------|
| `--ink`             | `#111111`   | `TokaColors.ink`                        |
| `--paper`           | `#F4F3F1`   | `TokaColors.paper`                      |
| `--accent`          | `#355872`   | `TokaColors.accent`                     |
| `--r-lg`            | `20px`      | `TokaShapes.lg` / `TokaShapes.shapeLg`  |
| `--r-xl`            | `32px`      | `TokaShapes.xl` / `TokaShapes.shapeXl`  |
| `--r-full`          | `9999px`    | `TokaShapes.full` / `TokaShapes.shapeFull` |
| `--sp-4`            | `16px`      | `TokaSpacing.sp4`                       |
| `--sp-6`            | `24px`      | `TokaSpacing.sp6`                       |
| `--font-body`       | `DM Sans`   | `fontFamily: 'DM Sans'`                 |
| `--font-mono`       | `DM Mono`   | `TokaTypography.mono`                   |
| `--ease-spring`     | `cubic-bezier(.34,1.56,.64,1)` | `TokaTheme.easeSpring` |
| `--dur-base`        | `220ms`     | `TokaTheme.durBase`                     |

---

## 10. Uso no App

### Estrutura de arquivos recomendada

```
lib/
└── theme/
    ├── toka_colors.dart
    ├── toka_color_scheme.dart
    ├── toka_typography.dart
    ├── toka_shapes.dart
    ├── toka_spacing.dart
    ├── toka_button_styles.dart
    ├── toka_input_styles.dart
    └── toka_theme.dart          ← exporta TokaTheme.light e TokaTheme.dark
```

### MaterialApp

```dart
// lib/main.dart

import 'package:flutter/material.dart';
import 'theme/toka_theme.dart';

void main() => runApp(const TokaApp());

class TokaApp extends StatelessWidget {
  const TokaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'TOKA',
      theme: TokaTheme.light,
      darkTheme: TokaThemeDark.dark,
      themeMode: ThemeMode.system, // respeita preferência do SO
      home: const HomePage(),
    );
  }
}
```

### Acessando tokens no código

```dart
// Cores via ColorScheme (recomendado — adapta ao tema ativo)
final cs = Theme.of(context).colorScheme;
cs.primary          // ink (light) / white (dark)
cs.secondary        // accent (light) / accentLight (dark)
cs.surface          // white (light) / darkSurface (dark)

// Cores diretas via constantes
Container(color: TokaColors.accent)

// Espaçamento
SizedBox(height: TokaSpacing.sp8)
Padding(padding: EdgeInsets.all(TokaSpacing.sp6))

// Shapes
Container(
  decoration: BoxDecoration(
    borderRadius: TokaShapes.xl,
    color: Theme.of(context).colorScheme.surface,
  ),
)

// Tipografia
Text('Heading', style: Theme.of(context).textTheme.headlineMedium)
Text('código', style: TokaTypography.mono)

// Botão com variante Accent
FilledButton(
  onPressed: () {},
  style: TokaButtonStyles.accent,
  child: const Text('Começar →'),
)

// Input Pill (busca)
TextField(
  decoration: TokaInputStyles.pill(hint: 'Pesquisar…'),
)
```

---

> **TOKA Design System v1.0** · Flutter Theme Specification  
> Todos os direitos reservados
