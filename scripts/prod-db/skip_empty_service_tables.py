"""Copy a pg_dump data file, blanking COPY blocks of empty auth/storage tables.

Line numbers stay the same. Tables with rows and all other schemas are kept.
"""
import re
import sys

EMPTY_CANDIDATE = re.compile(rb'COPY "(?:auth|storage)"\."[a-z0-9_]+" \(.*\) FROM stdin;\n')
ANY_COPY = re.compile(rb'COPY .* FROM stdin;\n')

with open(sys.argv[1], "rb") as source, open(sys.argv[2], "wb") as target:
    in_rows = False
    for line in source:
        if in_rows:
            target.write(line)
            in_rows = line != b"\\.\n"
        elif ANY_COPY.fullmatch(line):
            following = source.readline()
            if following == b"\\.\n" and EMPTY_CANDIDATE.fullmatch(line):
                target.write(b"\n\n")
            else:
                target.write(line + following)
                in_rows = following != b"\\.\n"
        else:
            target.write(line)
