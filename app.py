import ast
import math
import operator as op
import os
import re

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from flask_cors import CORS

# -----------------------------
# Initial Setup
# -----------------------------
load_dotenv()

app = Flask(__name__)
CORS(app)

# -----------------------------
# Gemini Configuration (optional — only used if GEMINI_API_KEY is set)
# -----------------------------
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
model = None

if GEMINI_API_KEY:
    import google.generativeai as genai

    genai.configure(api_key=GEMINI_API_KEY)
    model = genai.GenerativeModel("gemini-2.5-flash")


# ==========================================================
# SAFE EXPRESSION EVALUATOR
# Shared by the Basic and Scientific calculators, since both
# send a full expression string (e.g. "12+5*3" or "sin(45)+sqrt(16)")
# rather than one operation at a time. This replaces bare eval()
# with an allow-listed AST walker, so nothing outside basic math
# can ever run.
# ==========================================================

_ALLOWED_BINOPS = {
    ast.Add: op.add,
    ast.Sub: op.sub,
    ast.Mult: op.mul,
    ast.Div: op.truediv,
    ast.Mod: op.mod,
    ast.Pow: op.pow,
}

_ALLOWED_UNARYOPS = {
    ast.UAdd: op.pos,
    ast.USub: op.neg,
}

_ALLOWED_FUNCS = {
    "sin": lambda x: math.sin(math.radians(x)),
    "cos": lambda x: math.cos(math.radians(x)),
    "tan": lambda x: math.tan(math.radians(x)),
    "log": math.log10,
    "ln": math.log,
    "sqrt": math.sqrt,
    "factorial": lambda x: _safe_factorial(x),
}

_ALLOWED_NAMES = {
    "pi": math.pi,
    "e": math.e,
}

_FACTORIAL_LIMIT = 170  # math.factorial(171) already overflows a float


def _safe_factorial(x):
    n = int(x)
    if n < 0:
        raise ValueError("Factorial is not defined for negative numbers")
    if n != x:
        raise ValueError("Factorial requires a whole number")
    if n > _FACTORIAL_LIMIT:
        raise ValueError(f"Number too large for factorial (max {_FACTORIAL_LIMIT})")
    return math.factorial(n)


def _eval_node(node):
    if isinstance(node, ast.Expression):
        return _eval_node(node.body)

    if isinstance(node, ast.Constant):
        if isinstance(node.value, (int, float)):
            return node.value
        raise ValueError("Invalid constant in expression")

    if isinstance(node, ast.BinOp):
        op_type = type(node.op)
        if op_type not in _ALLOWED_BINOPS:
            raise ValueError("Operator not allowed")
        return _ALLOWED_BINOPS[op_type](_eval_node(node.left), _eval_node(node.right))

    if isinstance(node, ast.UnaryOp):
        op_type = type(node.op)
        if op_type not in _ALLOWED_UNARYOPS:
            raise ValueError("Operator not allowed")
        return _ALLOWED_UNARYOPS[op_type](_eval_node(node.operand))

    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name) or node.func.id not in _ALLOWED_FUNCS:
            raise ValueError("Function not allowed")
        if node.keywords:
            raise ValueError("Keyword arguments are not allowed")
        args = [_eval_node(a) for a in node.args]
        return _ALLOWED_FUNCS[node.func.id](*args)

    if isinstance(node, ast.Name):
        if node.id in _ALLOWED_NAMES:
            return _ALLOWED_NAMES[node.id]
        raise ValueError(f"Unknown name: {node.id}")

    raise ValueError("Expression contains something that isn't allowed")


def evaluate_expression(raw_expression: str):
    """Safely evaluate a calculator expression string and return a number."""
    if raw_expression is None or not raw_expression.strip():
        raise ValueError("Expression is empty")

    expr = raw_expression.strip()

    # "50%" -> "50/100"
    expr = expr.replace("%", "/100")

    # "^" (as used by the scientific keypad) -> Python's "**"
    expr = expr.replace("^", "**")

    # Factorial: convert "5!" -> "factorial(5)".
    # Only supported directly after a plain number (not after a
    # parenthesised sub-expression) to keep this safe and simple.
    expr = re.sub(r"(\d+(?:\.\d+)?)!", r"factorial(\1)", expr)

    if "!" in expr:
        raise ValueError("Factorial can only be used directly after a number")

    try:
        tree = ast.parse(expr, mode="eval")
        result = _eval_node(tree)
    except (SyntaxError, ValueError, ZeroDivisionError, OverflowError) as exc:
        raise ValueError(str(exc) or "Invalid expression") from exc

    if isinstance(result, complex):
        raise ValueError("Result is not a real number")

    return result


# -----------------------------
# Home Page
# -----------------------------
@app.route("/")
def home():
    return render_template("index.html")


# ==========================================================
# BASIC + SCIENTIFIC CALCULATOR
# Both keypads build a full expression string client-side and
# send it here. Function names (sin, cos, tan, log, ln, sqrt,
# factorial), "^" for power, and the constants pi/e are all
# understood by evaluate_expression().
# ==========================================================

@app.route("/calculate", methods=["POST"])
def calculate():
    data = request.get_json(silent=True) or {}
    expression = data.get("expression", "")

    try:
        answer = evaluate_expression(expression)
        return jsonify({"answer": answer})
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception:
        return jsonify({"error": "Invalid expression"}), 400


# ==========================================================
# GPA CALCULATOR
# The frontend's grade dropdown already sends the numeric grade
# point (e.g. "3.7" for an A-), so we use that value directly
# instead of mapping letters — this keeps the frontend's grading
# scale and the backend's math in one place instead of two.
# ==========================================================

MIN_GRADE_POINT = 0.0
MAX_GRADE_POINT = 4.0


@app.route("/gpa", methods=["POST"])
def calculate_gpa():
    data = request.get_json(silent=True) or {}
    courses = data.get("courses", [])

    if not isinstance(courses, list) or len(courses) == 0:
        return jsonify({"error": "Add at least one course"}), 400

    total_points = 0.0
    total_credits = 0.0

    for course in courses:
        try:
            grade_point = float(course.get("grade"))
            credit = float(course.get("credit"))
        except (TypeError, ValueError):
            return jsonify({"error": "Each course needs a valid grade and credit hours"}), 400

        if not (MIN_GRADE_POINT <= grade_point <= MAX_GRADE_POINT):
            return jsonify({"error": "Grade point out of range"}), 400
        if credit <= 0:
            return jsonify({"error": "Credit hours must be greater than 0"}), 400

        total_points += grade_point * credit
        total_credits += credit

    if total_credits == 0:
        return jsonify({"gpa": 0})

    gpa = total_points / total_credits
    return jsonify({"gpa": round(gpa, 2)})


# ==========================================================
# GEMINI AI (optional helper — not wired into the current UI)
# ==========================================================

@app.route("/gemini", methods=["POST"])
def gemini():
    if model is None:
        return jsonify({"error": "Gemini API key not configured."}), 500

    data = request.get_json(silent=True) or {}
    question = data.get("question", "")

    if question.strip() == "":
        return jsonify({"error": "Question cannot be empty."}), 400

    try:
        response = model.generate_content(question)
        return jsonify({"answer": response.text})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ==========================================================
# RUN APP
# ==========================================================

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)