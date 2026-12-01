import 'dart:math' as math;
import 'dart:ui';
import 'package:flutter/material.dart';

class AppGradients {
  static const Color bgBlack = Color(0xFF05060B);
  static const Color cyan = Color(0xFF00D2FF);
  static const Color indigo = Color(0xFF6366F1);
  static const Color violet = Color(0xFFA855F7);

  static const LinearGradient primaryGradient = LinearGradient(
    colors: [cyan, indigo, violet],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

class GlassBackground extends StatefulWidget {
  final Widget child;

  const GlassBackground({super.key, required this.child});

  @override
  State<GlassBackground> createState() => _GlassBackgroundState();
}

class _GlassBackgroundState extends State<GlassBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 10),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppGradients.bgBlack,
      child: Stack(
        children: [
          AnimatedBuilder(
            animation: _controller,
            builder: (context, _) {
              final t = _controller.value * math.pi * 2;
              final dx1 = math.sin(t) * 18;
              final dy1 = math.cos(t) * 14;
              final dx2 = math.cos(t) * 20;
              final dy2 = math.sin(t) * 16;

              return Stack(
                children: [
                  Positioned(
                    top: -110 + dy1,
                    left: -90 + dx1,
                    child: RepaintBoundary(
                      child: Container(
                        width: 310,
                        height: 310,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: RadialGradient(
                            colors: [
                              AppGradients.cyan.withValues(alpha: 0.17),
                              Colors.transparent,
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    bottom: -120 + dy2,
                    right: -100 + dx2,
                    child: RepaintBoundary(
                      child: Container(
                        width: 350,
                        height: 350,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: RadialGradient(
                            colors: [
                              AppGradients.violet.withValues(alpha: 0.17),
                              Colors.transparent,
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    top: 260 - dy1,
                    right: -80 + dx1,
                    child: RepaintBoundary(
                      child: Container(
                        width: 240,
                        height: 240,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: RadialGradient(
                            colors: [
                              AppGradients.indigo.withValues(alpha: 0.11),
                              Colors.transparent,
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
          widget.child,
        ],
      ),
    );
  }
}

/// Frosted BackdropFilter glass for static/chrome elements (top pill, composer, dialogs).
class GlassBox extends StatelessWidget {
  final Widget child;
  final double borderRadius;
  final EdgeInsetsGeometry? padding;
  final double blur;
  final double opacity;
  final Color? borderColor;
  final Gradient? gradient;
  final Gradient? borderGradient;

  const GlassBox({
    super.key,
    required this.child,
    this.borderRadius = 18,
    this.padding,
    this.blur = 18,
    this.opacity = 0.08,
    this.borderColor,
    this.gradient,
    this.borderGradient,
  });

  @override
  Widget build(BuildContext context) {
    final inner = ClipRRect(
      borderRadius: BorderRadius.circular(borderRadius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: blur, sigmaY: blur),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(borderRadius),
            gradient: gradient ??
                LinearGradient(
                  colors: [
                    Colors.white.withValues(alpha: opacity + 0.05),
                    Colors.white.withValues(alpha: opacity * 0.6),
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
            border: borderGradient == null
                ? Border.all(
                    color: borderColor ?? Colors.white.withValues(alpha: 0.16),
                    width: 1,
                  )
                : null,
          ),
          child: child,
        ),
      ),
    );

    if (borderGradient == null) return inner;

    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(borderRadius),
        gradient: borderGradient,
      ),
      padding: const EdgeInsets.all(1.3),
      child: inner,
    );
  }
}

/// High-performance 120fps glass surface (no BackdropFilter) for scrolling lists.
class GlassCard extends StatelessWidget {
  final Widget child;
  final double borderRadius;
  final EdgeInsetsGeometry? padding;
  final Color? borderColor;
  final Gradient? gradient;

  const GlassCard({
    super.key,
    required this.child,
    this.borderRadius = 18,
    this.padding,
    this.borderColor,
    this.gradient,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(borderRadius),
        gradient: gradient ??
            LinearGradient(
              colors: [
                Colors.white.withValues(alpha: 0.10),
                Colors.white.withValues(alpha: 0.04),
              ],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
        border: Border.all(
          color: borderColor ?? Colors.white.withValues(alpha: 0.14),
          width: 1,
        ),
      ),
      child: child,
    );
  }
}

/// Smooth 120fps slide-up + fade entrance when sending or receiving messages.
class AnimatedMessageEntrance extends StatelessWidget {
  final Widget child;

  const AnimatedMessageEntrance({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0.0, end: 1.0),
      duration: const Duration(milliseconds: 240),
      curve: Curves.easeOutCubic,
      builder: (context, value, child) {
        return Opacity(
          opacity: value,
          child: Transform.translate(
            offset: Offset(0, (1.0 - value) * 20.0),
            child: Transform.scale(
              scale: 0.96 + (value * 0.04),
              child: child,
            ),
          ),
        );
      },
      child: child,
    );
  }
}

/// Clean breathing Orion hero orb for the home screen.
class FloatingOrionOrb extends StatefulWidget {
  const FloatingOrionOrb({super.key});

  @override
  State<FloatingOrionOrb> createState() => _FloatingOrionOrbState();
}

class _FloatingOrionOrbState extends State<FloatingOrionOrb>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2400),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        final v = Curves.easeInOut.transform(_controller.value);
        final offsetY = (v - 0.5) * 6.0;
        final blur = 20.0 + (v * 12.0);
        final alpha = 0.30 + (v * 0.22);

        return Transform.translate(
          offset: Offset(0, offsetY),
          child: Container(
            width: 70,
            height: 70,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: AppGradients.primaryGradient,
              boxShadow: [
                BoxShadow(
                  color: AppGradients.cyan.withValues(alpha: alpha),
                  blurRadius: blur,
                  spreadRadius: 2,
                ),
              ],
            ),
            child: child,
          ),
        );
      },
      child: const Icon(
        Icons.auto_awesome_rounded,
        color: Colors.white,
        size: 32,
      ),
    );
  }
}

/// Liquid-light rotating gradient border around the composer input box.
class AnimatedGradientGlassBox extends StatefulWidget {
  final Widget child;
  final double borderRadius;
  final EdgeInsetsGeometry? padding;

  const AnimatedGradientGlassBox({
    super.key,
    required this.child,
    this.borderRadius = 26,
    this.padding,
  });

  @override
  State<AnimatedGradientGlassBox> createState() => _AnimatedGradientGlassBoxState();
}

class _AnimatedGradientGlassBoxState extends State<AnimatedGradientGlassBox>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 4),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return RepaintBoundary(
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, child) {
          final angle = _controller.value * math.pi * 2;
          return GlassBox(
            borderRadius: widget.borderRadius,
            blur: 14,
            padding: widget.padding,
          borderGradient: SweepGradient(
            colors: const [
              Color(0xCC00D2FF),
              Color(0x996366F1),
              Color(0xCCA855F7),
              Color(0xCCEC4899),
              Color(0xCC00D2FF),
            ],
            transform: GradientRotation(angle),
          ),
          gradient: LinearGradient(
            colors: [
              AppGradients.cyan.withValues(alpha: 0.13),
              AppGradients.indigo.withValues(alpha: 0.11),
              AppGradients.violet.withValues(alpha: 0.13),
            ],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
            child: child!,
          );
        },
        child: widget.child,
      ),
    );
  }
}

/// 3-dot wave typing animation while waiting for the first token.
class AnimatedThinkingDots extends StatefulWidget {
  const AnimatedThinkingDots({super.key});

  @override
  State<AnimatedThinkingDots> createState() => _AnimatedThinkingDotsState();
}

class _AnimatedThinkingDotsState extends State<AnimatedThinkingDots>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1000),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, _) {
          return Row(
            mainAxisSize: MainAxisSize.min,
            children: List.generate(3, (index) {
              final phase = (_controller.value - index * 0.2) % 1.0;
              final pulse = math.sin(phase * math.pi).clamp(0.0, 1.0);
              return Container(
                margin: const EdgeInsets.symmetric(horizontal: 3),
                width: 7,
                height: 7,
                transform: Matrix4.translationValues(0, -pulse * 4, 0),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: Color.lerp(
                    Colors.white38,
                    AppGradients.cyan,
                    pulse,
                  ),
                ),
              );
            }),
          );
        },
      ),
    );
  }
}

/// Pulsing gradient avatar for Orion while thinking/generating.
class PulsingGemmaAvatar extends StatefulWidget {
  final bool isAnimating;
  final double size;

  const PulsingGemmaAvatar({
    super.key,
    required this.isAnimating,
    this.size = 30,
  });

  @override
  State<PulsingGemmaAvatar> createState() => _PulsingGemmaAvatarState();
}

class _PulsingGemmaAvatarState extends State<PulsingGemmaAvatar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1100),
    );
    if (widget.isAnimating) _controller.repeat(reverse: true);
  }

  @override
  void didUpdateWidget(covariant PulsingGemmaAvatar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.isAnimating && !_controller.isAnimating) {
      _controller.repeat(reverse: true);
    } else if (!widget.isAnimating && _controller.isAnimating) {
      _controller.stop();
      _controller.value = 0;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        final glow = widget.isAnimating ? 0.30 + (_controller.value * 0.45) : 0.28;
        final scale = widget.isAnimating ? 1.0 + (_controller.value * 0.08) : 1.0;
        return Transform.scale(
          scale: scale,
          child: Container(
            width: widget.size,
            height: widget.size,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: AppGradients.primaryGradient,
              boxShadow: [
                BoxShadow(
                  color: AppGradients.cyan.withValues(alpha: glow),
                  blurRadius: widget.isAnimating ? 14 : 8,
                ),
              ],
            ),
            child: child,
          ),
        );
      },
      child: Icon(
        Icons.auto_awesome_rounded,
        color: Colors.white,
        size: widget.size * 0.53,
      ),
    );
  }
}

/// Smooth spring scale + fade dialog transition.
Future<T?> showSpringDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  Color barrierColor = const Color(0xA6000000),
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Dismiss',
    barrierColor: barrierColor,
    transitionDuration: const Duration(milliseconds: 260),
    pageBuilder: (ctx, _, _) => builder(ctx),
    transitionBuilder: (ctx, anim, _, child) {
      final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutBack);
      return FadeTransition(
        opacity: anim,
        child: ScaleTransition(
          scale: Tween<double>(begin: 0.90, end: 1.0).animate(curved),
          child: child,
        ),
      );
    },
  );
}

/// Staggered slide-up + fade entrance for cards, settings sections, and action items.
class StaggeredSlideIn extends StatefulWidget {
  final Widget child;
  final int index;
  final Duration baseDelay;

  const StaggeredSlideIn({
    super.key,
    required this.child,
    required this.index,
    this.baseDelay = const Duration(milliseconds: 55),
  });

  @override
  State<StaggeredSlideIn> createState() => _StaggeredSlideInState();
}

class _StaggeredSlideInState extends State<StaggeredSlideIn>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _fade;
  late final Animation<Offset> _slide;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 320),
    );
    final curved = CurvedAnimation(parent: _ctrl, curve: Curves.easeOutCubic);
    _fade = curved;
    _slide = Tween<Offset>(
      begin: const Offset(0, 0.08),
      end: Offset.zero,
    ).animate(curved);

    Future.delayed(widget.baseDelay * widget.index, () {
      if (mounted) _ctrl.forward();
    });
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: _fade,
      child: SlideTransition(
        position: _slide,
        child: widget.child,
      ),
    );
  }
}
