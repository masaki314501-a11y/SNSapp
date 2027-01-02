"""label_template.html に下書きを埋め込んで、正解の直し画面を書く。使い方: make_label.py <下書きjson> <出すhtml>"""
import sys, os
t = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "label_template.html")).read()
open(sys.argv[2], "w").write(t.replace("__DOC__", open(sys.argv[1]).read()))
